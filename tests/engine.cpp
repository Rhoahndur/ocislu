#include "../core/engine.hpp"
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <string_view>
#include <vector>
using namespace ocislu;

struct Trace {
    std::vector<Move> moves;
    std::vector<Issue> issues;
    void issue(U32, Issue i) { issues.push_back(i); }
    void move(const Move& m) { moves.push_back(m); }
    bool saw(Issue i) const { return std::find(issues.begin(),issues.end(),i)!=issues.end(); }
    Kind kind(int i) const { return Kind(moves.at(i).flags & 255); }
};
Trace parse(std::string_view text, Dialect d = Dialect::Marlin) {
    Engine<Trace> p{};
    p.dialect = d;
    p.parse(text.data(),text.size());
    return p.sink;
}
bool near(double a, double b) { return std::abs(a-b) < .0001; }

int main() {
    auto a = parse("\xef\xbb\xbf; test\r\nG21\nG90\nG1X1Y2Z.2F600\n;TYPE:External perimeter\n"
                   "N4 G1X11E1*2\nG92 X0 E0\ng1 x3 e.2\nG4 P500");
    assert(a.moves.size()==3 && a.issues.empty());
    assert(a.moves[0].line==6 && a.moves[0].flags==(Outer<<8|Deposit));
    assert(a.moves[1].to.x==14 && near(a.moves[1].extrusion,.2));
    assert(a.kind(2)==Dwell && near(a.moves[2].time,1.8));

    auto b = parse("G1 X0 Y0 Z.2 F600\nM83\nG1 E-1\nG1 Z1\nG1 X2\nG1 Z.2\n"
                   "G1 X12 E2\nG1 Z.4\nG1 X5 E1\nG1 E-1\nG1 E1");
    assert(b.moves.size()==10 && b.kind(0)==Retract && b.kind(1)==Travel);
    assert(b.kind(4)==Prime && b.moves[4].to.x==7 && b.kind(5)==Deposit);
    assert(b.moves[5].from.x==7 && b.moves[5].layer==1 && b.moves[7].layer==2);
    assert(b.kind(9)==Prime && b.moves[9].layer==2);

    const char* modes = "G1 X2 Y2 Z2 F600\nM83\nG1 X3 E2\nG90\nG1 X4 E3\n"
                        "G91\nM82\nG1 X-1 E6";
    auto marlin = parse(modes);
    auto klipper = parse(modes,Dialect::Klipper);
    assert(marlin.moves[1].extrusion==1 && klipper.moves[1].extrusion==3);
    assert(marlin.moves[2].extrusion==3 && klipper.moves[2].extrusion==6);
    assert(klipper.moves.back().to.x==3);

    auto inches = parse("G20\nG1 X0 Y0 Z1 F60\nG1 X1 E.1\nG21\nG1 X50.8");
    assert(inches.saw(Issue::Inches) && near(inches.moves[0].to.x,25.4));
    assert(near(inches.moves[0].extrusion,2.54) && near(inches.moves.back().time,2));

    auto arc = parse("G1 X0 Y0 Z1 F600\nG3 X10 Y10 I0 J10 E2\nG2 X20 Y0 R10 E4\n"
                     "G3 X20 Y0 I5 J0 Z2 E6");
    assert(arc.moves.size()>60 && !arc.saw(Issue::Arc) && arc.saw(Issue::Spiral));
    double sum = 0;
    for (const auto& m : arc.moves) {
        assert(m.line>=2 && m.line<=4 && m.layer==1);
        sum += m.extrusion;
    }
    assert(near(sum,6) && arc.moves.back().to.x==20 && arc.moves.back().to.z==2);
    assert(std::abs(arc.moves.back().time - 6.28)<.02);
    auto major = parse("G1 X0 Y0 Z1 F600\nG2 X10 Y10 R-10 E1");
    assert(std::abs(major.moves.back().time-4.71)<.01);

    auto broken = parse("G1 X0 Y0 Z1 F600\nG1 X1 E1\nMY_MACRO A=9\nG1 X8 E2\n"
                        "G1 X3 Y1 Z.4\nG1 X4 E3\nG1 Xbad E4\nG1 X5 E5");
    assert(broken.moves.size()==2 && broken.saw(Issue::Unknown) && broken.saw(Issue::Malformed));
    assert(broken.saw(Issue::Unlocated) && broken.moves.back().from.x==3);
    auto invalidArc = parse("G1 X0 Y0 Z1 F60\nG2 X10 Y10 R1 E1\nG1 X100");
    assert(invalidArc.moves.empty() && invalidArc.saw(Issue::Arc));
    auto unknownOffset = parse("G92 X0\nG1 X2 Y1 Z1\nG1 X3 E1\nG28 X\nG1 X0\nG1 X4 E2");
    assert(unknownOffset.saw(Issue::Offset) && unknownOffset.moves.size()==1);
    assert(unknownOffset.moves[0].from.x==0);
    assert(parse("T1\nG1 X0 Y0 Z0").saw(Issue::MultiTool));
    assert(parse("M200 D1.75").saw(Issue::Volumetric));
    assert(parse("G1 X1000001 Y0 Z0").saw(Issue::Limit));
    auto hints = parse("G1 X0 Y0 Z.2\n;LAYER:0\n;TYPE:WALL-OUTER\nG1 X1 E1\n"
                       ";CHANGE_LAYER\n; FEATURE: Sparse infill\n; WIDTH: 0.6\nG1 X2 E2\nG1 Z.1\nG1 X3 E3");
    assert(hints.moves[0].layer==1 && hints.moves[1].layer==2 && hints.moves[3].layer==3);
    assert(hints.moves[1].flags==(Fill<<8|Deposit) && near(hints.moves[1].width,.6));
    assert(hints.saw(Issue::Sequential) && hints.saw(Issue::NoFeed));
    std::puts("Native engine checks passed");
}
