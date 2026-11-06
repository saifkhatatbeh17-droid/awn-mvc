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
        bool Available(AutoSlot slot) => !fixedSlots.Concat(placed).Any(old => old.Day == slot.Day && old.Start < slot.End && slot.Start < old.End &&
            (old.Employee == slot.Employee || old.Class == slot.Class || old.Room == slot.Room));
        List<AutoSlot> Choices(AutoAssignment a) => (from day in days from p in periods from room in rooms
            where room.Capacity >= a.Capacity
            let slot = new AutoSlot(a.Id, a.Employee, a.Class, day, p.Id, room.Id, p.Start, p.End)
            where Available(slot)
            orderby fixedSlots.Concat(placed).Count(s => s.Assignment == a.Id && s.Day == day),
                fixedSlots.Concat(placed).Count(s => s.Employee == a.Employee && s.Day == day), p.Start, day, room.Id
            select slot).ToList();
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
                if (candidates.Select(s => (s.Day, s.Period)).Distinct().Count() < remaining[a.Id]) return false;
                if (choices is null || candidates.Count < choices.Count) { next = a; choices = candidates; }
            }
            if (next is null) return true;
            foreach (var slot in choices!)
            {
                placed.Add(slot); remaining[next.Id]--;
                if (Search()) return true;
                remaining[next.Id]++; placed.RemoveAt(placed.Count - 1);
            }
            return false;
        }
        if (!Search()) throw new TimetableProblem(409, "لا يوجد توزيع كامل ضمن الأوقات والقاعات والحصص المثبتة حاليًا. لم يُحفظ أي تغيير.");
        return placed;
    }
}
