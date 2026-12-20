#include "engine.hpp"
#include <array>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <string>
#include <string_view>
using namespace ocislu;

namespace {
constexpr const char* descriptions[] = {
#define ISSUE(id, severity, message) message,
#include "issues.def"
#undef ISSUE
};

struct Summary {
    bool raw = false;
    U32 count = 0;
    double filament = 0;
    std::array<U32, std::size(descriptions)> counts{};
    void issue(U32 line, Issue code) {
        if (!counts[U32(code)]++)
            std::fprintf(stderr,"Line %u: %s\n",line,descriptions[U32(code)]);
    }
    void move(const Move& m) {
        ++count;
        if ((m.flags & 255) == Deposit) filament += m.extrusion;
        if (raw) std::fwrite(&m,sizeof(m),1,stdout);
    }
};
}

int main(int argc, char** argv) {
    Engine<Summary> parser{};
    std::string_view file;
    for (int i=1; i<argc; ++i) {
        std::string_view flag = argv[i];
        if (flag=="--klipper") parser.dialect = Dialect::Klipper;
        else if (flag=="--raw") parser.sink.raw = true;
        else if (file.empty()) file = flag;
        else return 2;
    }
    if (file.empty()) {
        std::cerr << "Usage: ocislu [--klipper] [--raw] FILE.gcode | -\n";
        return 2;
    }
    std::ifstream stream;
    if (file!="-") stream.open(std::string(file),std::ios::binary);
    std::istream& input = file=="-" ? std::cin : stream;
    if (!input) { std::cerr << "Cannot open file\n"; return 2; }
    std::ios::sync_with_stdio(false);
    std::string line;
    while (std::getline(input,line)) {
        if (line.size()>=262144 || line.find('\0')!=std::string::npos) {
            std::cerr << "Expected text G-code with lines under 256 KiB\n";
            return 1;
        }
        line += '\n';
        parser.parse(line.data(),U32(line.size()));
        if (parser.fatal) return 1;
    }
    if (input.bad() || !parser.sink.count) {
        std::cerr << "Failed to read a replayable job\n";
        return 1;
    }
    if (!parser.sink.raw) {
        std::printf("%u segments, %u deposition layers, %.3f mm deposited filament, %.3f s nominal motion\n",
                    parser.sink.count,parser.layer,parser.sink.filament,parser.elapsed);
    }
    return std::ferror(stdout) ? 1 : 0;
}
