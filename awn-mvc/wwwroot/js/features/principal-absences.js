(() => {
  const escape = value => AwnUtils.escapeHtml(String(value ?? ""));
  let selectedDate = "";

  function groups(records) {
    const grades = new Map();
    for (const row of records) {
      if (!grades.has(row.gradeId)) grades.set(row.gradeId, { name: row.gradeName, sections: new Map() });
      const sections = grades.get(row.gradeId).sections;
      if (!sections.has(row.classId)) sections.set(row.classId, { name: row.className, students: [] });
      sections.get(row.classId).students.push(row.studentName);
    }
    return [...grades.values()].map(grade => `
      <section class="sql-card">
        <h3>${escape(grade.name)}</h3>
        ${[...grade.sections.values()].map(section => `
          <h4>الشعبة: ${escape(section.name)}</h4>
          <ul>${section.students.map(name => `<li>${escape(name)}</li>`).join("")}</ul>
        `).join("")}
      </section>
    `).join("");
  }

  async function mount(host) {
    host.innerHTML = `<section class="sql-card">
      <h2>الغياب الصباحي</h2>
      <form data-absence-date>
        <label>تاريخ الكشف<input type="date" name="date" value="${escape(selectedDate)}" required></label>
        <button type="submit">عرض الكشف</button>
      </form>
      <p data-absence-status role="status"></p>
      <div data-absence-results></div>
    </section>`;
    const form = host.querySelector("form");
    const status = host.querySelector("[data-absence-status]");
    const results = host.querySelector("[data-absence-results]");
    const dateInput = form.elements.date;
    const button = form.querySelector("button");

    async function load(date) {
      dateInput.disabled = button.disabled = true;
      status.setAttribute("role", "status");
      status.textContent = "جارٍ تحميل كشف الغياب…";
      results.replaceChildren();
      try {
        const data = await AwnHttp.data("/api/attendance/absences" + (date ? "?date=" + encodeURIComponent(date) : ""));
        selectedDate = dateInput.value = data.date;
        status.textContent = data.records.length
          ? `عدد الطلبة الغائبين: ${data.records.length}`
          : "لا يوجد غياب مسجّل في الكشوف الصباحية المرسلة لهذا التاريخ.";
        results.innerHTML = groups(data.records);
      } catch {
        status.setAttribute("role", "alert");
        status.textContent = "تعذّر تحميل كشف الغياب. أعد المحاولة.";
      } finally {
        dateInput.disabled = button.disabled = false;
      }
    }
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!button.disabled) load(dateInput.value);
    });
    await load(selectedDate);
  }

  window.AwnPrincipalAbsences = Object.freeze({ mount });
})();
