using awn_mvc.Timetables;

static Guid Id(int n) => new(n,0,0,new byte[8]);
static void Assert(bool value,string message){if(!value)throw new Exception(message);}
static void Reject(Action test){try{test();}catch(TimetableProblem){return;}throw new Exception("Expected impossible allocation to be rejected");}
var teacher=Id(1);var section=Id(2);var room=new AutoRoom(Id(3),"Room",30);
Assert(WorkloadBalance.Recommend(20,[15,15],[0,0]).SequenceEqual([10,10]),"Demand must be balanced over available staff");
Assert(WorkloadBalance.Recommend(40,[10,10],[0,0]).SequenceEqual([10,10]),"Shortage must not overrun teacher capacity");
Assert(WorkloadBalance.Recommend(10,[20,20],[0,0]).SequenceEqual([5,5]),"Surplus should not invent extra demand");
Assert(WorkloadBalance.Recommend(20,[20,20],[15,0]).SequenceEqual([15,5]),"Existing assignments must be preserved in recommendations");
var p1=new AutoPeriod(Id(4),"P1",8*3600,9*3600);
var p2=new AutoPeriod(Id(5),"P2",9*3600,10*3600);
var a=new AutoAssignment(Id(6),teacher,section,"Subject A",3,25);
var b=new AutoAssignment(Id(7),teacher,Id(8),"Subject B",1,25);
var slots=AutoTimetablePlanner.Plan([a,b],[p1,p2],[room],[],[7,1]);
Assert(slots.Count==4,"Must allocate exact weekly quotas");
Assert(slots.Count(s=>s.Assignment==a.Id)==3,"Per-section count must match");
foreach(var x in slots)foreach(var y in slots.Where(y=>y!=x))
    Assert(x.Day!=y.Day||x.End<=y.Start||y.End<=x.Start||x.Employee!=y.Employee&&x.Class!=y.Class&&x.Room!=y.Room,"Teacher, section or room overlap");
Assert(slots.All(s=>s.Day is 7 or 1),"Use only the permitted school days");
Assert(slots.SequenceEqual(AutoTimetablePlanner.Plan([a,b],[p1,p2],[room],[],[7,1])),"Preview generation must be deterministic");
var existing=new AutoSlot(a.Id,teacher,section,7,p1.Id,room.Id,p1.Start,p1.End);
var addition=AutoTimetablePlanner.Plan([a with{Weekly=2}],[p1,p2],[room],[existing],[7]);
Assert(addition.Count==1&&addition[0].Period==p2.Id,"Preserve fixed lessons and fill only the deficit");
Assert(AutoTimetablePlanner.Plan([a with{Weekly=1}],[p1],[room],[existing],[7]).Count==0,"Do not duplicate an already fulfilled quota");
Reject(()=>AutoTimetablePlanner.Plan([a with{Weekly=0}],[p1],[room],[existing],[7]));
Reject(()=>AutoTimetablePlanner.Plan([a],[p1],[room],[],[7]));
Reject(()=>AutoTimetablePlanner.Plan([a with{Weekly=1}],[p1],[room with{Capacity=20}],[],[7]));
var overlap=new AutoPeriod(Id(9),"Overlapping P",p1.End-30,p2.End);
Reject(()=>AutoTimetablePlanner.Plan([a with{Weekly=2}],[p1,overlap],[room],[],[7]));
var otherTeacher=new AutoSlot(Id(10),Id(11),section,7,p1.Id,Id(12),p1.Start,p1.End);
Reject(()=>AutoTimetablePlanner.Plan([a with{Weekly=1}],[p1],[room],[otherTeacher],[7]));
var roomOccupied=otherTeacher with{Class=Id(13),Room=room.Id};
Reject(()=>AutoTimetablePlanner.Plan([a with{Weekly=1}],[p1],[room],[roomOccupied],[7]));
using var cts=new CancellationTokenSource();cts.Cancel();
try{AutoTimetablePlanner.Plan([a],[p1],[room],[],[7],cts.Token);throw new Exception("Cancellation ignored");}catch(OperationCanceledException){}
Console.WriteLine("PASS: exact quotas, deterministic previews, fixed lessons, teacher/class/room conflicts, seconds precision, capacity, impossible allocations and cancellation.");
