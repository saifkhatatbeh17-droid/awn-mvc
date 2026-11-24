namespace awn_mvc.Timetables;

public sealed record AutoPeriod(Guid Id, string Name, int Start, int End);
public sealed record AutoRoom(Guid Id, string Name, int Capacity);
public sealed record AutoAssignment(Guid Id, Guid Employee, Guid Class, string Label, int Weekly, int Capacity);
public sealed record AutoSlot(Guid Assignment, Guid Employee, Guid Class, int Day, Guid Period, Guid? Room, int Start, int End);

public static class AutoTimetablePlanner
{
    public static IReadOnlyList<AutoSlot> Plan(IReadOnlyList<AutoAssignment> assignments,
        IReadOnlyList<AutoPeriod> periods, IReadOnlyList<AutoRoom> rooms, IReadOnlyList<AutoSlot> fixedSlots,
        IReadOnlyList<int> days, CancellationToken cancellation = default)
    {
        var placed = new List<AutoSlot>();
        var remaining = assignments.ToDictionary(a => a.Id, a => a.Weekly - fixedSlots.Count(s => s.Assignment == a.Id));
        if (remaining.Values.Any(n => n < 0)) throw new TimetableProblem(409, "النصاب المحدد أقل من الحصص المجدولة. راجع الجدول الحالي قبل تخفيض النصاب.");
        if (remaining.Values.Sum() > 250) throw new TimetableProblem(400, "النصاب المطلوب أكبر من نطاق التوزيع المتاح.");
        var nodes = 0;
        var timer = System.Diagnostics.Stopwatch.StartNew();
        // A whole school's lessons are fixed slots, so busy times are indexed by teacher, section and room per day
        // instead of being scanned for every candidate.
        var busy = new Dictionary<(Guid, int), List<(int Start, int End)>>();
        var perAssignmentDay = new Dictionary<(Guid, int), int>();
        var perEmployeeDay = new Dictionary<(Guid, int), int>();
        void Mark(AutoSlot slot, bool add)
        {
            foreach (var key in slot.Room is Guid room ? new[] { slot.Employee, slot.Class, room } : new[] { slot.Employee, slot.Class })
            {
                if (!busy.TryGetValue((key, slot.Day), out var list)) busy[(key, slot.Day)] = list = new();
                if (add) list.Add((slot.Start, slot.End)); else list.Remove((slot.Start, slot.End));
            }
            var step = add ? 1 : -1;
            perAssignmentDay[(slot.Assignment, slot.Day)] = perAssignmentDay.GetValueOrDefault((slot.Assignment, slot.Day)) + step;
            perEmployeeDay[(slot.Employee, slot.Day)] = perEmployeeDay.GetValueOrDefault((slot.Employee, slot.Day)) + step;
        }
        bool Free(Guid key, int day, int start, int end) =>
            !busy.TryGetValue((key, day), out var list) || list.All(b => b.End <= start || end <= b.Start);
        foreach (var slot in fixedSlots) Mark(slot, true);
        var roomOrder = rooms.OrderBy(r => r.Id).ToList();
        // One candidate per day and period: the first free room that fits, so rooms do not multiply the search.
        List<AutoSlot> Choices(AutoAssignment a)
        {
            var list = new List<AutoSlot>();
            foreach (var day in days)
                foreach (var p in periods)
                {
                    if (!Free(a.Employee, day, p.Start, p.End) || !Free(a.Class, day, p.Start, p.End)) continue;
                    var room = roomOrder.FirstOrDefault(r => r.Capacity >= a.Capacity && Free(r.Id, day, p.Start, p.End));
                    if (room is not null) list.Add(new AutoSlot(a.Id, a.Employee, a.Class, day, p.Id, room.Id, p.Start, p.End));
                }
            return list.OrderBy(s => perAssignmentDay.GetValueOrDefault((a.Id, s.Day)))
                .ThenBy(s => perEmployeeDay.GetValueOrDefault((a.Employee, s.Day))).ThenBy(s => s.Start).ThenBy(s => s.Day).ThenBy(s => s.Room).ToList();
        }
        bool Search()
        {
            cancellation.ThrowIfCancellationRequested();
            if (++nodes > 100000 || timer.Elapsed > TimeSpan.FromSeconds(4))
                throw new TimetableProblem(409, "لم يكتمل البحث ضمن الوقت المتاح. راجع كثافة النصاب والحصص المثبتة أو أضف فترات وقاعات متاحة.");
            AutoAssignment? next = null;
            List<AutoSlot>? choices = null;
            foreach (var a in assignments.Where(a => remaining[a.Id] > 0))
            {
                var candidates = Choices(a);
                if (candidates.Count < remaining[a.Id]) return false;
                if (choices is null || candidates.Count < choices.Count) { next = a; choices = candidates; }
            }
            if (next is null) return true;
            foreach (var slot in choices!)
            {
                placed.Add(slot); Mark(slot, true); remaining[next.Id]--;
                if (Search()) return true;
                remaining[next.Id]++; Mark(slot, false); placed.RemoveAt(placed.Count - 1);
            }
            return false;
        }
        if (!Search()) throw new TimetableProblem(409, "لا يوجد توزيع كامل ضمن الأوقات والقاعات والحصص المثبتة حاليًا. لم يُحفظ أي تغيير.");
        return placed;
    }
}
