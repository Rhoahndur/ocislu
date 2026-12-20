#pragma once

// One freestanding translation unit runs natively and in a WebAssembly worker.
// Use double precision for machine state. Only the indexed display data is rounded.
namespace ocislu {
using U32 = unsigned int;
static_assert(sizeof(U32) == 4);

enum class Dialect { Marlin, Klipper };
enum Kind : U32 { Travel, Deposit, Retract, Prime, Dwell };
enum Feature : U32 { UnknownFeature, Outer, Inner, Fill, Solid, Support, Bridge, Skirt, Custom };
enum class Issue {
#define ISSUE(id, severity, message) id,
#include "issues.def"
#undef ISSUE
};

struct Point { double x, y, z; };
struct Vertex { float x, y, z; };
struct Move {
    double time;
    Vertex from, to;
    float extrusion, speed;
    U32 line, layer;
    float width;
    U32 flags; // low byte = kind, next byte = feature
};
static_assert(sizeof(Move) == 56);
inline Vertex vertex(Point p) { return {float(p.x), float(p.y), float(p.z)}; }
inline double sq(double n) { return n*n; }
inline double absd(double n) { return n < 0 ? -n : n; }
inline double length(Point a, Point b) {
    return __builtin_sqrt(sq(b.x-a.x) + sq(b.y-a.y) + sq(b.z-a.z));
}
inline Point lerp(Point a, Point b, double t) {
    return {a.x+(b.x-a.x)*t, a.y+(b.y-a.y)*t, a.z+(b.z-a.z)*t};
}

struct Text {
    const char *p, *end;
    static char upper(char c) { return (c >= 'a' && c <= 'z') ? char(c-32) : c; }
    void trim() { while (p < end && *p <= ' ' && *p >= 0) ++p; }
    bool take(const char* word) {
        const char *next = p;
        while (*word) {
            if (next == end || upper(*next++) != *word++) return false;
        }
        p = next;
        return true;
    }
    bool commandName(const char* name) const {
        Text s = *this;
        return s.take(name) && (s.p==s.end || *s.p<=' ');
    }
    // Adjacent fields like X3E2 are common. E starts a new word, never an exponent.
    bool number(double &v) {
        bool neg = take("-");
        if (!neg) take("+");
        v = 0;
        bool digit = false;
        while (p < end && *p >= '0' && *p <= '9') {
            v = v*10 + (*p++ - '0');
            if (v > 1e10) return false;
            digit = true;
        }
        if (take(".")) {
            double place = .1;
            while (p < end && *p >= '0' && *p <= '9') {
                v += (*p++ - '0') * place;
                place *= .1;
                digit = true;
            }
        }
        if (neg) v = -v;
        return digit;
    }
};

struct Words {
    double value[26];
    U32 mask = 0;
    bool has(char c) const { return mask & (1u << (c-'A')); }
    double get(char c, double fallback = 0) const { return has(c) ? value[c-'A'] : fallback; }
    bool only(const char* allowed) const {
        U32 remaining = mask;
        while (*allowed) remaining &= ~(1u << (*allowed++-'A'));
        return !remaining;
    }
    bool read(Text s, bool homing = false) {
        while (true) {
            s.trim();
            if (s.p == s.end || *s.p == '*') return true;
            if (s.take("(")) {
                while (s.p < s.end && *s.p != ')') ++s.p;
                if (!s.take(")")) return false;
                continue;
            }
            char key = Text::upper(*s.p++);
            if (key < 'A' || key > 'Z' || has(key)) return false;
            s.trim();
            double n = 0;
            if (!s.number(n) && !(homing && key >= 'W')) return false;
            value[key-'A'] = n;
            mask |= 1u << (key-'A');
        }
    }
};

struct Axis {
    double pos = 0, offset = 0;
    bool known = false, validOffset = true;
    void move(double n, bool relative) {
        if (relative) pos += n;
        else { pos = offset+n; known = validOffset; }
    }
    void reset(double n) {
        validOffset = known;
        if (known) offset = pos-n;
    }
};

inline Feature featureName(Text s) {
    s.trim();
    if (s.take("EXTERNAL PERIMETER") || s.take("WALL-OUTER") || s.take("OUTER WALL") || s.take("OVERHANG WALL") || s.take("OVERHANG PERIMETER")) return Outer;
    if (s.take("PERIMETER") || s.take("WALL-INNER") || s.take("INNER WALL")) return Inner;
    if (s.take("BRIDGE") || s.take("INTERNAL BRIDGE")) return Bridge;
    if (s.take("SUPPORT")) return Support;
    if (s.take("SKIRT") || s.take("BRIM") || s.take("RAFT")) return Skirt;
    if (s.take("FILL") || s.take("SPARSE INFILL") || s.take("INTERNAL INFILL")) return Fill;
    if (s.take("SOLID") || s.take("INTERNAL SOLID") || s.take("TOP") || s.take("BOTTOM") ||
        s.take("SKIN") || s.take("IRONING")) return Solid;
    if (s.take("CUSTOM") || s.take("PURGE") || s.take("PRIME") || s.take("WIPE TOWER")) return Custom;
    return UnknownFeature;
}

template<class Sink> struct Engine {
    Sink sink;
    Dialect dialect = Dialect::Marlin;
    Axis x, y, z;
    bool relative = false, eRelative = false, eKnown = true, xyPlane = true;
    double unit = 1, e = 0, debt = 0, speed = 0, elapsed = 0;
    double width = .45, lastZ = 0;
    U32 line = 0, layer = 0, sloped = 0;
    Feature feature = UnknownFeature;
    bool layerHint = false, missingFeed = false, spiral = false, sequential = false;
    bool fatal = false, hasModel = false, hasCustom = false;

    bool located() const { return x.known && y.known && z.known; }
    Point pos() const { return {x.pos, y.pos, z.pos}; }
    void issue(Issue code) { sink.issue(line, code); }
    void gap(Issue code) {
        issue(code);
        x.known = y.known = z.known = false;
        eKnown = false;
        debt = 0;
    }
    void stop(Issue code) { issue(code); fatal = true; }

    void comment(Text s) {
        s.trim();
        if (s.take("TYPE:") || s.take("FEATURE:")) {
            feature = featureName(s);
        } else if (s.take("LAYER_CHANGE") || s.take("CHANGE_LAYER") || s.take("LAYER:")) {
            layerHint = true;
            feature = UnknownFeature;
        } else if (s.take("WIDTH:") || s.take("LINE_WIDTH:")) {
            s.trim();
            double w;
            if (s.number(w) && w >= .01 && w <= 5) width = w;
        }
    }

    void save(Point a, Point b, double de, Kind kind, double seconds) {
        if (kind == Deposit) {
            // A travel hop should never introduce a layer. Sloping paths without
            // hints remain one group until deposition levels out.
            const bool slope = absd(b.z-a.z) > .00001;
            if (feature == Custom && !hasCustom) {
                issue(Issue::Purge);
                hasCustom = true;
            }
            // A startup purge precedes the first slicer layer. Attach it to
            // layer one so the first model extrusion still has that number.
            const bool startup = !hasModel;
            if (!layer || (!startup && (layerHint || (!slope && absd(b.z-lastZ) > .0001)))) {
                if (layer && b.z < lastZ-.0001 && !sequential) {
                    sequential = true;
                    issue(Issue::Sequential);
                }
                ++layer;
            }
            if (slope && ++sloped >= 3 && !spiral) {
                spiral = true;
                issue(Issue::Spiral);
            }
            if (!slope) sloped = 0;
            if (feature != Custom) hasModel = true;
            layerHint = false;
            lastZ = b.z;
        }
        elapsed += seconds;
        // Travel after an explicit boundary belongs to the incoming layer.
        const U32 displayLayer = !layer ? 1 : (layerHint && hasModel ? layer+1 : layer);
        sink.move({elapsed, vertex(a), vertex(b), float(de), float(speed), line,
                   displayLayer, float(width), kind | (U32(feature) << 8)});
    }

    void segment(Point a, Point b, double de) {
        const double dist = length(a,b);
        if (dist < 1e-9 && absd(de) < 1e-9) return;
        if (!speed && !missingFeed) { missingFeed = true; issue(Issue::NoFeed); }
        const double duration = speed ? (dist > 1e-9 ? dist : absd(de)) / speed : 0;
        if (de < -1e-9) {
            debt -= de;
            save(a,b,de,Retract,duration);
        } else if (de > 1e-9) {
            const double recovery = de < debt ? de : debt;
            debt -= recovery;
            if (dist < 1e-9 || de-recovery < 1e-9) save(a,b,de,Prime,duration);
            else {
                // Extrusion used to refill a retracted nozzle is not deposited.
                const double f = recovery/de;
                const Point start = lerp(a,b,f);
                if (recovery > 1e-9) save(a,start,recovery,Prime,duration*f);
                save(start,b,de-recovery,Deposit,duration*(1-f));
            }
        } else save(a,b,0,Travel,duration);
    }

    void arc(Point a, Point b, double de, const Words& w, bool clockwise);

    void motion(int g, const Words& w) {
        if (w.has('F')) {
            if (w.get('F') < .000001) return gap(Issue::Malformed);
            speed = w.get('F') * unit / 60;
        }
        const Point a = pos();
        const bool startKnown = located();
        if (w.has('X')) x.move(w.get('X')*unit,relative);
        if (w.has('Y')) y.move(w.get('Y')*unit,relative);
        if (w.has('Z')) z.move(w.get('Z')*unit,relative);
        double de = 0;
        bool extrusionKnown = true;
        if (w.has('E')) {
            const double val = w.get('E')*unit;
            if (eRelative || (dialect == Dialect::Klipper && relative)) {
                de = val;
                e += val;
            } else {
                extrusionKnown = eKnown;
                de = val-e;
                e = val;
                eKnown = true;
            }
        }
        if (absd(x.pos)>1e6 || absd(y.pos)>1e6 || absd(z.pos)>1e6 || absd(e)>1e9)
            return stop(Issue::Limit);
        if (!startKnown || !located() || !extrusionKnown) {
            if (absd(de)>1e-9 || !extrusionKnown || g>1) issue(Issue::Unlocated);
            if (extrusionKnown && de < 0) debt -= de;
            else if (de > 0) debt = debt > de ? debt-de : 0;
            return;
        }
        if (g <= 1) segment(a,pos(),de);
        else arc(a,pos(),de,w,g==2);
    }

    void command(Text s);
    void parse(const char *data, U32 size) {
        const char *end = data+size;
        if (!line && size>=3 && (unsigned char)data[0]==239 &&
            (unsigned char)data[1]==187 && (unsigned char)data[2]==191) data+=3;
        while (data<end && !fatal) {
            ++line;
            const char *start = data;
            while (data<end && *data!='\n' && *data!=';') ++data;
            Text cmd{start,data};
            cmd.trim();
            if (cmd.p < cmd.end) command(cmd);
            if (data<end && *data==';') {
                start = ++data;
                while (data<end && *data!='\n') ++data;
                comment({start,data});
            }
            if (data<end) ++data;
        }
    }
};

template<class Sink>
void Engine<Sink>::arc(Point a, Point b, double de, const Words& w, bool clockwise) {
    constexpr double pi = 3.141592653589793;
    const bool byRadius = w.has('R');
    if (!xyPlane || byRadius == (w.has('I') || w.has('J')) || w.has('K') || w.has('P'))
        return gap(Issue::Arc);
    double cx, cy;
    if (byRadius) {
        const double r = w.get('R')*unit;
        const double dx = b.x-a.x, dy = b.y-a.y;
        const double chord2 = dx*dx+dy*dy;
        if (chord2 < 1e-12 || chord2 > 4*r*r+1e-9) return gap(Issue::Arc);
        const double h2 = r*r/chord2-.25;
        const double k = (clockwise != (r<0) ? -1 : 1) * __builtin_sqrt(h2>0 ? h2 : 0);
        cx = (a.x+b.x)/2 - k*dy;
        cy = (a.y+b.y)/2 + k*dx;
    } else {
        cx = a.x+w.get('I')*unit;
        cy = a.y+w.get('J')*unit;
    }
    const double r = __builtin_sqrt(sq(a.x-cx)+sq(a.y-cy));
    if (r < .00001 || absd(__builtin_sqrt(sq(b.x-cx)+sq(b.y-cy))-r) > .05)
        return gap(Issue::Arc);
    const double start = __builtin_atan2(a.y-cy,a.x-cx);
    double sweep = __builtin_atan2(b.y-cy,b.x-cx)-start;
    if (clockwise && sweep >= 0) sweep -= 2*pi;
    if (!clockwise && sweep <= 0) sweep += 2*pi;
    // Bound both chord error (~0.01 mm) and angular step (10 degrees).
    const double step = __builtin_sqrt(.08/r);
    const double n = __builtin_ceil(absd(sweep)/(step < pi/18 ? step : pi/18));
    if (n>32768 || r>1e6 || n<1) return stop(Issue::Limit);
    const U32 count = U32(n);
    Point prev = a;
    for (U32 i=1; i<=count; ++i) {
        const double f = double(i)/count;
        const double angle = start+sweep*f;
        Point next = i==count ? b : Point{cx+r*__builtin_cos(angle),
                                           cy+r*__builtin_sin(angle), a.z+(b.z-a.z)*f};
        segment(prev,next,de/count);
        prev = next;
    }
}

template<class Sink>
void Engine<Sink>::command(Text s) {
    if (s.take("N")) {
        double n;
        if (!s.number(n)) return gap(Issue::Malformed);
        s.trim();
    }
    while (s.take("(")) {
        while (s.p<s.end && *s.p!=')') ++s.p;
        if (!s.take(")")) return gap(Issue::Malformed);
        s.trim();
    }
    if (s.p==s.end || *s.p=='%') return;
    // Klipper's built-in metadata/configuration commands do not change XYZ.
    // Other extended commands might be macros which move the toolhead.
    if (dialect==Dialect::Klipper && Text::upper(*s.p)!='G') {
        if (s.commandName("SET_PRESSURE_ADVANCE") || s.commandName("SET_VELOCITY_LIMIT") ||
            s.commandName("SET_FAN_SPEED") || s.commandName("SET_HEATER_TEMPERATURE") ||
            s.commandName("TURN_OFF_HEATERS") || s.commandName("SET_PRINT_STATS_INFO") ||
            s.commandName("EXCLUDE_OBJECT_START") || s.commandName("EXCLUDE_OBJECT_END") ||
            s.commandName("EXCLUDE_OBJECT_DEFINE") || s.commandName("RESPOND")) return;
        if (s.commandName("TEMPERATURE_WAIT")) return issue(Issue::Wait);
        if (s.commandName("ACTIVATE_EXTRUDER")) return stop(Issue::MultiTool);
    }
    const char group = Text::upper(*s.p++);
    double id;
    if ((group!='G' && group!='M' && group!='T') || !s.number(id)) return gap(Issue::Unknown);
    if (group=='M' && id>=862 && id<863) return; // Prusa firmware compatibility checks
    if (id < 0 || id > 99999 || id != int(id)) return gap(Issue::Malformed);
    const int code = int(id);
    if (group == 'T') {
        if (code != 0) stop(Issue::MultiTool);
        return;
    }
    Words w;
    if (group == 'M') {
        switch (code) {
            case 82: eRelative = false; return;
            case 83: eRelative = true; return;
            case 0: case 1: case 109: case 190: case 191: case 116:
                return issue(Issue::Wait);
            case 200:
                if (!w.read(s) || (w.get('D',1)!=0 && w.get('S',1)!=0)) stop(Issue::Volumetric);
                return;
            case 220: case 221: return issue(Issue::Override);
            // These affect hardware settings, display or acceleration, not the
            // commanded Cartesian path. Unknown M commands can invoke macros.
            case 17: case 18: case 73: case 75: case 77: case 80: case 81:
            case 84: case 92: case 104: case 105: case 106: case 107: case 110:
            case 114: case 115: case 117: case 118: case 140: case 141: case 155:
            case 201: case 203: case 204: case 205: case 207: case 208:
            case 300: case 302: case 400: case 420: case 486: case 593:
            case 862: case 900: case 907:
                return;
            default: return gap(Issue::Unknown);
        }
    }
    switch (code) {
        case 0: case 1: case 2: case 3:
            if (!w.read(s) || !w.only(code<=1 ? "XYZEF" : "XYZEFIJRKP")) return gap(Issue::Malformed);
            return motion(code,w);
        case 4: {
            if (!w.read(s) || !w.only("PS")) return gap(Issue::Malformed);
            const double t = w.get('S',w.get('P')/1000);
            if (t < 0) return issue(Issue::Malformed);
            if (located() && t>0) save(pos(),pos(),0,Dwell,t);
            else if (t>0) issue(Issue::Wait);
            return;
        }
        case 10: case 11:
            s.trim();
            if (s.p!=s.end) return gap(Issue::Unknown);
            return issue(Issue::FirmwareRetract);
        case 17: case 18: case 19: xyPlane = code==17; return;
        case 20: unit = 25.4; return issue(Issue::Inches);
        case 21: unit = 1; return;
        case 28: {
            if (!w.read(s,true)) return gap(Issue::Malformed);
            const bool all = !w.has('X') && !w.has('Y') && !w.has('Z');
            if (all || w.has('X')) x = {};
            if (all || w.has('Y')) y = {};
            if (all || w.has('Z')) z = {};
            return issue(Issue::Homing);
        }
        case 90: case 91:
            relative = code==91;
            if (dialect==Dialect::Marlin) eRelative = relative;
            return;
        case 92: {
            if (!w.read(s) || !w.only("XYZE")) return gap(Issue::Malformed);
            const bool all = dialect==Dialect::Klipper && !w.mask;
            if (all || w.has('X')) x.reset(w.get('X')*unit);
            if (all || w.has('Y')) y.reset(w.get('Y')*unit);
            if (all || w.has('Z')) z.reset(w.get('Z')*unit);
            if (!x.validOffset || !y.validOffset || !z.validOffset) issue(Issue::Offset);
            if (all || w.has('E')) { e = w.get('E')*unit; eKnown = true; }
            return;
        }
        default: return gap(Issue::Unknown);
    }
}
} // namespace ocislu
