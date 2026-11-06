namespace awn_mvc.Timetables;
public static class WorkloadBalance
{
 public static int[] Recommend(int demand,IReadOnlyList<int> capacity,IReadOnlyList<int> assigned)
 {
  if(demand<0||capacity.Count!=assigned.Count||capacity.Any(n=>n<0)||assigned.Any(n=>n<0))throw new ArgumentException("Invalid workload inputs");
  var result=assigned.ToArray();var remaining=Math.Max(0,demand-result.Sum());
  while(remaining>0){var next=Enumerable.Range(0,result.Length).Where(i=>result[i]<capacity[i]).OrderBy(i=>result[i]).ThenBy(i=>i).DefaultIfEmpty(-1).First();if(next<0)break;result[next]++;remaining--;}
  return result;
 }
}
