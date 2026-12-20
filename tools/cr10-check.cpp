// macOS CR-10 V2 serial diagnostic. Build with make serial.
#include <IOKit/serial/ioss.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <termios.h>
#include <fcntl.h>
#include <sys/select.h>
#include <algorithm>
#include <unistd.h>
#include <chrono>
#include <filesystem>
#include <iostream>
#include <regex>
#include <string>
#include <thread>
#include <vector>
#include <system_error>

using namespace std::chrono_literals;
using Clock = std::chrono::steady_clock;
using std::string;

static void check(int n, const char* operation) {
    if (n < 0) throw std::system_error(errno, std::generic_category(), operation);
}

static bool candidate(const string& path) {
    static const std::regex usb(R"(^/dev/cu\.(usbserial|usbmodem|wchusbserial|SLAB_USBtoUART|usbUART)[a-zA-Z0-9._-]*$)");
    return std::regex_match(path,usb);
}

static string firmwareName(const string&);
static string temperatures(const string&);

static string bootVersion(const string& text) {
    static const std::regex banner(R"((?:^|\n)[ ]*(?:echo:[ ]*)?(Marlin +[a-zA-Z0-9._+-]+))",std::regex::icase);
    std::smatch m;
    return std::regex_search(text,m,banner)?m[1].str():"";
}

// Marlin NO_TIMEOUTS emits an exact "wait" line when its command buffer is
// empty. "echo:busy: processing" and other lines do not establish readiness.
static bool idleWait(const string& text) {
    size_t start=0;
    while (start<text.size()) {
        const auto end=text.find('\n',start);
        if (end==string::npos) break;
        string line=text.substr(start,end-start);
        if (!line.empty() && line.back()=='\r') line.pop_back();
        if (line=="wait") return true;
        start=end+1;
    }
    return false;
}

struct Port {
    int fd;
    termios original{};
    bool restore = false;
    explicit Port(const string& path) : fd(open(path.c_str(),O_RDWR|O_NOCTTY|O_NONBLOCK|O_NOFOLLOW)) {
        check(fd,"Cannot open USB serial device");
    }
    Port(const Port&) = delete;
    ~Port() {
        if (restore) tcsetattr(fd,TCSANOW,&original);
        close(fd);
    }
    bool verbose=false;
    string startup;
    std::chrono::milliseconds startupMinimum{15000};
    void configure(speed_t baud) {
        if (restore) throw std::runtime_error("Already configured");
        if (!isatty(fd)) throw std::runtime_error("Not a serial terminal");
        if (fd>=FD_SETSIZE) throw std::runtime_error("Port descriptor exceeds select limit");
        check(ioctl(fd,TIOCEXCL),"Cannot obtain exclusive access");
        check(tcgetattr(fd,&original),"Read serial configuration");
        termios options=original;
        cfmakeraw(&options);
        options.c_cflag &= ~(PARENB|CSTOPB|CSIZE|CRTSCTS);
        options.c_cflag |= CLOCAL|CREAD|CS8;
        options.c_iflag &= ~(IXON|IXOFF|IXANY);
        options.c_cc[VMIN]=1;
        options.c_cc[VTIME]=0;
        check(cfsetspeed(&options,B115200),"Set 115200 baud");
        check(tcsetattr(fd,TCSANOW,&options),"Configure serial port");
        restore=true;
        if (baud!=115200) check(ioctl(fd,IOSSIOSPEED,&baud),"Set custom baud rate");
        // This board resets at open and can pause for several seconds before
        // reporting its stored settings. A quiet banner alone is not readiness.
        if (verbose) std::cerr<<"Waiting for printer startup (15–90 seconds)...\n";
        startup=receive("Startup",90000ms);
        const auto version=bootVersion(startup);
        if (!version.empty()) std::cerr<<"Startup firmware: "<<version<<"\n";
        if (startup.find("SD init fail")!=string::npos)
            std::cerr<<"Printer reported SD init fail during startup.\n";
    }
    string receive(const string& label,std::chrono::milliseconds duration) const {
        const bool boot=label=="Startup";
        const auto begin=Clock::now(), stop=begin+duration;
        auto last=begin, completedAt=begin;
        string data;
        bool complete=false, ready=false;
        auto nextProgress=begin+5s;
        size_t observed=0;
        auto printBytes=[](const string& text) {
            const char* hex="0123456789ABCDEF";
            for (unsigned char c:text) {
                if (c=='\n') std::cerr<<" | ";
                else if (c>=32 && c<127) std::cerr<<c;
                else if (c!='\r') std::cerr<<"\\x"<<hex[c>>4]<<hex[c&15];
            }
        };
        while (Clock::now()<stop) {
            const auto now=Clock::now();
            if (boot && now-begin>=startupMinimum && (ready || now-last>=1500ms)) break;
            if (!boot && complete && now-completedAt>=400ms) break;
            if (data.size()>=32768) throw std::runtime_error("Unexpected volume of serial data");
            if (boot && verbose && now>=nextProgress) {
                std::cerr<<"Startup "<<std::chrono::duration_cast<std::chrono::seconds>(now-begin).count()
                         <<"s · "<<data.size()<<" bytes · latest: ";
                if (data.size()==observed) std::cerr<<"no new data";
                else {
                    const size_t start=std::max(observed,data.size()>240?data.size()-240:0);
                    string tail=data.substr(start);
                    tail=tail.substr(0,tail.find("UUID:"));
                    printBytes(tail);
                }
                std::cerr<<'\n';
                observed=data.size();
                nextProgress=now+5s;
            }
            fd_set readable;
            FD_ZERO(&readable);
            FD_SET(fd,&readable);
            timeval timeout{0,100000};
            int rc=select(fd+1,&readable,nullptr,nullptr,&timeout);
            if (rc<0 && errno==EINTR) continue;
            check(rc,"Wait for serial data");
            if (!rc) continue;
            char buf[512];
            const auto n=read(fd,buf,sizeof buf);
            if (n<0 && (errno==EAGAIN || errno==EINTR)) continue;
            check(static_cast<int>(n),"Read printer reply");
            if (!n) throw std::runtime_error("USB serial device disconnected");
            data.append(buf,n);
            if (boot && !ready && idleWait(data) && !bootVersion(data).empty()) {
                ready=true;
                if (verbose) std::cerr<<"Marlin reports an empty command buffer (wait).\n";
            }
            last=Clock::now();
            if (!boot && !complete && data.ends_with('\n')) {
                complete=label=="M115" ? !firmwareName(data).empty() : !temperatures(data).empty();
                if (complete) completedAt=Clock::now();
            }
        }
        if (boot && !ready && Clock::now()-last<1500ms)
            std::cerr<<"Startup wait expired with traffic still active. Checking for query replies at the fixed baud rate.\n";
        if (verbose) {
            std::cerr<<label<<" ("<<data.size()<<" bytes): ";
            if (data.empty()) std::cerr<<"no response";
            auto end=std::min<size_t>(data.size(),boot?150:320);
            end=std::min(end,data.find("UUID:"));
            const char* hex="0123456789ABCDEF";
            for (size_t i=0;i<end;i++) {
                unsigned char c=data[i];
                if (c=='\n') std::cerr<<" | ";
                else if (c>=32 && c<127) std::cerr<<c;
                else if (c!='\r') std::cerr<<"\\x"<<hex[c>>4]<<hex[c&15];
            }
            if (end<data.size()) std::cerr<<"...";
            std::cerr<<'\n';
        }
        // Never print terminal controls even if a port is at the wrong speed.
        for (char& c:data) if ((c<32 && c!='\n') || c>126) c=' ';
        return data;
    }
    string operator()(const string& command) const {
        if (command!="M115\n" && command!="M105\n") throw std::runtime_error("Blocked non-query command");
        auto written=write(fd,command.data(),command.size());
        check(static_cast<int>(written),"Write query");
        if (written!=static_cast<ssize_t>(command.size())) throw std::runtime_error("Incomplete write");
        return receive(command.substr(0,4),4500ms);
    }
};

static string firmwareName(const string& identity) {
    static const std::regex name(R"(FIRMWARE_NAME:[ ]*([^\n]+))",std::regex::icase);
    std::smatch match;
    if (!std::regex_search(identity,match,name)) return {};
    string label=match[1].str();
    for (auto key:{" SOURCE_CODE_URL:"," PROTOCOL_VERSION:"," MACHINE_TYPE:"," UUID:"})
        label=label.substr(0,label.find(key));
    while (!label.empty() && label.back()==' ') label.pop_back();
    return label.substr(0,100);
}

static string temperatures(const string& status) {
    std::smatch hotend,bed;
    // Require both readings on one report line. Do not combine stale fragments.
    static const std::regex nozzle(R"((?:^|\s)T0?: *(-?[0-9]+(?:\.[0-9]+)?)(?:\s|/|$))");
    static const std::regex plate(R"((?:^|\s)B: *(-?[0-9]+(?:\.[0-9]+)?)(?:\s|/|$))");
    for (size_t start=0;start<status.size();) {
        const auto end=status.find('\n',start);
        const string line=status.substr(start,end-start);
        if (std::regex_search(line,hotend,nozzle) && std::regex_search(line,bed,plate))
            return "Nozzle: "+hotend[1].str()+" C\nBed: "+bed[1].str()+" C";
        if (end==string::npos) break;
        start=end+1;
    }
    return {};
}

template<class Query> static string probe(Query&& query,bool diagnostic=false) {
    string label,temps;
    for (int attempt=0; attempt<(diagnostic?2:1) && label.empty(); ++attempt) {
        label=firmwareName(query("M115\n"));
    }
    if (!diagnostic && label.empty())
        throw std::runtime_error("No recognized M115 identity. Try --diagnose on the idle printer.");
    for (int attempt=0; attempt<(diagnostic?2:1) && temps.empty(); ++attempt) {
        const string reply=query("M105\n");
        if (label.empty()) label=firmwareName(reply);
        temps=temperatures(reply);
    }
    if (label.empty() && temps.empty()) return {};
    if (!diagnostic && temps.empty()) throw std::runtime_error("Missing nozzle or bed temperature");
    if (label.empty()) label="unidentified (temperature report received)";
    if (temps.empty()) temps="No complete nozzle and bed temperature report.";
    return "Firmware: "+label+"\n"+temps;
}
static int selftest() {
    if (bootVersion("\xffstart\r\necho: External Reset\r\nMarlin 2.0_DW5\r\n")!="Marlin 2.0_DW5") return 1;
    if (!temperatures("ok T:23.5\nB:24.7\n").empty()) return 1;
    if (!firmwareName("Marlin 2.0_DW5\necho:SD init fail\n").empty()) return 1;
    if (!idleWait("start\r\nwait\r\nwait\n") || idleWait("echo:busy: processing\n") ||
        idleWait("please wait\n") || idleWait("wait") || idleWait("echo:wait\n")) return 1;
    std::vector<string> sent;
    const string output=probe([&](const string& q) {
        sent.push_back(q);
        return q=="M115\n"?string("FIRMWARE_NAME:Marlin SIM SOURCE_CODE_URL:example\nok\n"):
                           string("ok T:22.4 /0.0 B:21.9 /0.0 @:0 B@:0\n");
    });
    if (sent!=std::vector<string>{"M115\n","M105\n"} ||
        output!="Firmware: Marlin SIM\nNozzle: 22.4 C\nBed: 21.9 C") return 1;
    int calls=0;
    try { probe([&](auto){++calls;return string("ok\n");}); return 1; }
    catch (const std::runtime_error&) { if (calls!=1) return 1; }
    try { probe([](auto){return string("FIRMWARE_NAME:Marlin\nok T:21\n");}); return 1; }
    catch (const std::runtime_error&) {}
    auto partial=probe([](const string& cmd) {
        return cmd=="M115\n"?string("ok\n"):string("ok T0:23.3 /0 B:24 /0\n");
    },true);
    if (partial.find("23.3")==string::npos || partial.find("unidentified")==string::npos) return 1;
    if (!probe([](const string&){return string("ok\n");},true).empty()) return 1;
    if (candidate("/dev/cu.debug-console") || candidate("/dev/cu.usbserial/../other") ||
        !candidate("/dev/cu.wchusbserial1234")) return 1;
    std::cout<<"PASS: simulated replies, missing data and port checks. No physical device opened.\n";
    return 0;
}

#ifndef OCISLU_SERIAL_TEST
int main(int argc,char** argv) try {
    if (argc==2 && string(argv[1])=="--self-test") return selftest();
    if (argc==1 || (argc==2 && string(argv[1])=="--list")) {
        int count=0;
        for (const auto& file:std::filesystem::directory_iterator("/dev")) {
            const string path=file.path();
            if (candidate(path)) { std::cout<<path<<'\n'; ++count; }
        }
        if (!count) std::cout<<"No matching USB serial devices.\n";
        return 0;
    }
    const bool diag=argc>=2 && string(argv[1])=="--diagnose";
    if ((argc!=3 && argc!=4) || (!diag && string(argv[1])!="--idle") || !candidate(argv[2]) ||
        (argc==4 && string(argv[3])!="115200" && string(argv[3])!="250000")) {
        std::cerr<<"Usage: cr10-check --list | --self-test | (--diagnose or --idle) PORT [250000|115200]\n"
                   "Use only the verified printer port with an idle printer. Opening serial can reset a board.\n";
        return 2;
    }
    const speed_t rate=argc==4 && string(argv[3])=="115200"?115200:250000;
    Port port(argv[2]);
    port.verbose=diag;
    std::cerr<<"Testing "<<rate<<" baud on "<<argv[2]<<" (fixed speed)\n";
    port.configure(rate);
    const string result=probe(port,diag);
    if (result.empty()) {
        if (!bootVersion(port.startup).empty())
            throw std::runtime_error("Readable Marlin startup, but no confirmed query reply at this baud rate.");
        throw std::runtime_error("No recognized firmware or temperature reply.");
    }
    std::cout<<"Printer replied at "<<rate<<" baud\n"<<result<<'\n';
    return 0;
} catch (const std::exception& e) {
    std::cerr<<e.what()<<'\n';
    return 1;
}

#endif
