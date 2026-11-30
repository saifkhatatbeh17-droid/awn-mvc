(() => {
  if (!window.AWN_CONFIG?.apiBaseUrl || window.AWN_CONFIG.demoMode) return;
  AwnSession.ready.then(async (user) => {
    if (!user) return;
    try {
      const data = await AwnHttp.data("/api/auth/contexts");
      if (data.records.length < 2) return;
      const header = document.querySelector("[data-app-header]");
      if (!header) return;
      const field = document.createElement("label");
      field.className = "awn-context-switch";
      field.textContent = AwnRoles.pageRole() === "operations" ? "القسم والمدرسة" : "مساحة العمل";
      const select = document.createElement("select");
      select.setAttribute("aria-label", "الدور والمدرسة");
      for (const row of data.records) {
        const option = document.createElement("option");
        option.value = row.grantId;
        option.textContent =
          (AwnRoles.definitions[row.role]?.label || row.role) +
          " · " +
          (row.school || row.organization || "المنصة");
        option.selected = row.grantId === data.currentGrantId;
        select.append(option);
      }
      field.append(select);
      const message = document.createElement("span");
      message.setAttribute("role", "status");
      field.append(message);
      header.append(field);
      select.addEventListener("change", async () => {
        if (!AwnSession.canLeave()) {
          select.value = data.currentGrantId;
          return;
        }
        const main = document.querySelector("main"),
          wasInert = main?.hasAttribute("inert");
        main?.setAttribute("inert", "");
        select.disabled = true;
        message.textContent = "جارٍ تبديل مساحة العمل…";
        try {
          const result = await AwnHttp.data("/api/auth/contexts", {
            method: "POST",
            body: JSON.stringify({ grantId: select.value }),
          });
          AwnSession.commitLeave();
          AwnSession.set(result.user);
          location.assign(AwnRoles.dashboardFor(AwnSession.current()));
        } catch (error) {
          message.textContent = error.message;
          select.value = data.currentGrantId;
          select.disabled = false;
        } finally {
          if (!wasInert) main?.removeAttribute("inert");
        }
      });
    } catch (error) {
      window.AwnUI?.notify(error.message, "error");
    }
  });
})();
