#define OCISLU_SERIAL_TEST
#include "../tools/cr10-check.cpp"
#include <util.h>
#include <poll.h>
#include <cassert>
int main() {
 assert(selftest()==0);
 int master,slave; char name[256];
 assert(openpty(&master,&slave,name,nullptr,nullptr)==0);
 Port port(name); close(slave); port.verbose=true; port.startupMinimum=1000ms;
 const auto begin=Clock::now();
 std::thread fw([&]{
  std::this_thread::sleep_for(100ms);
  string boot="start\r\nMarlin 2.0_DW5\r\nwait\r";
  assert(write(master,boot.data(),boot.size())==ssize_t(boot.size()));
  std::this_thread::sleep_for(100ms);
  assert(write(master,"\n",1)==1);
  for(int i=0;i<2;i++){
   pollfd p{master,POLLIN,0};
   const auto deadline=Clock::now()+5s;
   int result=0;
   while((result=poll(&p,1,150))==0) {
    assert(Clock::now()<deadline);
    assert(write(master,"wait\n",5)==5);
   }
   assert(result>0);
   string cmd; char c;
   while(read(master,&c,1)==1 && c!='\n') cmd+=c;
   assert(cmd==(i?"M105":"M115"));
   string reply=i?"ok T:23.75 /0 B:22.47 /0\n":"FIRMWARE_NAME:Marlin 2.0_DW5 TM3D SSMDBB\nok\n";
   assert(write(master,reply.data(),reply.size())==ssize_t(reply.size()));
  }
 });
 port.configure(115200);
 assert(Clock::now()-begin<3s);
 const auto result=probe(port,true);
 fw.join(); close(master);
 assert(result=="Firmware: Marlin 2.0_DW5 TM3D SSMDBB\nNozzle: 23.75 C\nBed: 22.47 C");
 std::cout<<"PASS: fragmented wait signals readiness during periodic traffic\n";
}
