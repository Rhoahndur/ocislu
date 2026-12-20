#include "engine.hpp"
using namespace ocislu;

// All buffers are owned by the worker. No heap, libc or external runtime.
extern "C" void record_issue(U32 line, U32 issue);
extern "C" void flush_moves(U32 count);

struct Batch {
    static constexpr U32 capacity = 8192;
    U32 used = 0;
    Move* output = nullptr;
    void issue(U32 line, Issue code) { record_issue(line,U32(code)); }
    void flush() {
        if (used) flush_moves(used);
        used = 0;
    }
    void move(const Move& m) {
        output[used++] = m;
        if (used == capacity) flush();
    }
};

using Parser = Engine<Batch>;
#define API(name) extern "C" __attribute__((export_name(#name)))
API(init) U32 init(Parser* parser, Move* output, U32 dialect, double width) {
    *parser = {};
    parser->sink.output = output;
    parser->dialect = dialect==1 ? Dialect::Klipper : Dialect::Marlin;
    parser->width = width;
    return sizeof(Parser);
}

API(feed) U32 feed(Parser* parser, const char* data, U32 size) {
    parser->parse(data,size);
    parser->sink.flush();
    return parser->fatal;
}
