import { authenticate, DASHBOARDS_BY_ROLE } from "../services/auth-service.js?v=departments-20261124";

// Login and dashboards use the same validated session.
const existingSession = await AwnSession.ready;
if (existingSession) window.location.replace(AwnRoles.dashboardFor(existingSession));

const messages = {
  ar: {
    pageTitle: "تسجيل الدخول | عون",
    skipToLogin: "انتقل إلى تسجيل الدخول",
    heading: "أهلًا بعودتك.",
    description: "سجّل الدخول لمتابعة يومك المدرسي.",
    usernameLabel: "اسم المستخدم",
    usernameHint: "استخدم الحساب الذي زوّدتك به مدرستك.",
    passwordLabel: "كلمة المرور",
    showPassword: "إظهار كلمة المرور",
    hidePassword: "إخفاء كلمة المرور",
    submit: "تسجيل الدخول",
    loading: "جارٍ التحقق…",
    signedIn: "تم الدخول، لحظة…",
    capsLock: "زر الأحرف الكبيرة (Caps Lock) مفعّل.",
    support: "تحتاج مساعدة في الدخول؟ تواصل مع مسؤول مدرستك.",
    passLabel: "بطاقة دخولك إلى عون",
    entryKicker: "كلّ الأدوار. بداية واحدة.",
    entryLineOne: "هنا،",
    entryLineTwo: "يبدأ يومك.",
    entryLineThree: "ويكبر أثرك.",
    entryNote: "مساحة تجمع مدرستك، وتترك لك مساحة لتصنع الفرق.",
    entrySignature: "معك. في كلّ خطوة.",
    artCaption: "كلّ فكرة، تفتح أفقًا.",
    artIndex: "مساحة للتعلّم. ومساحة لك.",
    footerNote: "التعلّم يبدأ بالإنسان.",
    aboutUs: "من نحن",
    copyright: "© عون — مساحة تجمع مدرستك",
    invalidCredentials: "تعذر تسجيل الدخول. تحقق من البيانات وحاول مرة أخرى.",
    sessionExpired: "انتهت جلستك لعدم النشاط أو لانقضاء مدتها. سجّل الدخول للمتابعة.",
    serviceUnavailable: "تعذر الاتصال بخدمة الدخول. تحقق من الاتصال أو تواصل مع مسؤول النظام.",
    forgotPassword: "نسيت كلمة المرور؟",
    helpTitle: "نسيت كلمة المرور؟",
    helpText: "اكتب اسم المستخدم، وسيصل طلبك إلى مسؤول تقنية المعلومات في مدرستك. سيتأكد من هويتك ثم يعطيك كلمة مرور مؤقتة تغيّرها عند أول دخول.",
    helpSubmit: "إرسال الطلب",
    helpSending: "جارٍ الإرسال…",
    helpDone: "وصل طلبك. إذا كان اسم المستخدم صحيحًا، سيتواصل معك مسؤول تقنية المعلومات في مدرستك ويعطيك كلمة مرور مؤقتة.",
    helpNote: "لا تشارك كلمة المرور المؤقتة مع أحد، وغيّرها عند أول دخول.",
    helpBack: "العودة إلى تسجيل الدخول",
    helpMissing: "اكتب اسم المستخدم أولًا.",
    helpBusy: "أرسلت طلبات كثيرة. انتظر دقيقة ثم حاول مجددًا.",
    helpFailed: "تعذر إرسال الطلب الآن. حاول لاحقًا أو تواصل مع مسؤول مدرستك.",
  },
  en: {
    pageTitle: "Sign in | Awn",
    skipToLogin: "Skip to sign in",
    heading: "Welcome back.",
    description: "Sign in to continue your school day.",
    usernameLabel: "Username",
    usernameHint: "Use the account provided by your school.",
    passwordLabel: "Password",
    showPassword: "Show password",
    hidePassword: "Hide password",
    submit: "Sign in",
    loading: "Checking…",
    signedIn: "Signed in, one moment…",
    capsLock: "Caps Lock is on.",
    support: "Need help signing in? Contact your school administrator.",
    passLabel: "Your entry pass to Awn",
    entryKicker: "Every role. One beginning.",
    entryLineOne: "Your day.",
    entryLineTwo: "Your space.",
    entryLineThree: "Your impact.",
    entryNote: "A space that brings your school together, and gives you room to make a difference.",
    entrySignature: "With you. Every step.",
    artCaption: "Every idea opens a possibility.",
    artIndex: "Room to learn. Room for you.",
    footerNote: "Learning begins with people.",
    aboutUs: "About Us",
    copyright: "© Awn — Bringing your school together",
    invalidCredentials: "Sign-in failed. Check your details and try again.",
    sessionExpired: "Your session ended after a period without activity. Sign in to continue.",
    serviceUnavailable: "The sign-in service is unavailable. Check your connection or contact the system administrator.",
    forgotPassword: "Forgot your password?",
    helpTitle: "Forgot your password?",
    helpText: "Enter your username and your request reaches your school's IT administrator. They will confirm who you are and give you a temporary password to change when you sign in.",
    helpSubmit: "Send request",
    helpSending: "Sending…",
    helpDone: "Your request is in. If the username is right, your school's IT administrator will contact you with a temporary password.",
    helpNote: "Do not share the temporary password, and change it when you sign in.",
    helpBack: "Back to sign in",
    helpMissing: "Enter your username first.",
    helpBusy: "Too many requests. Wait a minute and try again.",
    helpFailed: "The request could not be sent. Try later or contact your school administrator.",
  },
};

const form = document.querySelector("[data-auth-form]");
const errorAlert = document.querySelector("[data-error]");
const statusMessage = document.querySelector("[data-status]");
const submitButton = document.querySelector("[data-submit]");
const submitLabel = document.querySelector("[data-submit-label]");
const spinner = document.querySelector("[data-spinner]");
const passwordInput = document.querySelector("#password");
const passwordToggle = document.querySelector("[data-password-toggle]");
let language = document.documentElement.lang === "en" ? "en" : "ar";
let currentErrorKey = null;

function translate(key) {
  return messages[language][key] ?? messages.ar[key] ?? key;
}

function renderLanguage() {
  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = translate(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", translate(element.dataset.i18nAria));
  });
  document.querySelector("[data-language-toggle]").textContent = language === "ar" ? "English" : "العربية";
  document.querySelector("[data-language-toggle]").setAttribute("aria-label", language === "ar" ? "Switch language" : "تغيير اللغة");
  document.title = translate("pageTitle");
  if (currentErrorKey && !errorAlert.hidden) errorAlert.textContent = translate(currentErrorKey);
  if (submitButton.disabled) submitLabel.textContent = translate("loading");
  if (helpErrorKey && helpError && !helpError.hidden) helpError.textContent = translate(helpErrorKey);
}

function setLoading(isLoading) {
  AwnUI.setBusy(submitButton, isLoading);
  submitButton.setAttribute("aria-busy", String(isLoading));
  spinner.hidden = !isLoading;
  submitLabel.textContent = translate(isLoading ? "loading" : "submit");
}

function setEntryState(state) {
  // Presentation only: index.css animates the pass, the book and the button from this state.
  delete document.body.dataset.entryState;
  if (!state) return;
  void document.body.offsetWidth;
  document.body.dataset.entryState = state;
}

function showError(key) {
  setEntryState("error");
  currentErrorKey = key;
  errorAlert.textContent = translate(key);
  errorAlert.hidden = false;
  statusMessage.textContent = "";
}

function isLocalDashboardPath(path) {
  return typeof path === "string" && (Object.values(DASHBOARDS_BY_ROLE).includes(path) || path === "admin-operations.html");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  errorAlert.hidden = true;
  currentErrorKey = null;
  statusMessage.textContent = "";
  setEntryState(null);

  if (!form.reportValidity()) return;

  const values = new FormData(form);
  setLoading(true);
  setEntryState("loading");
  let signedIn = false;

  try {
    const authResult = await authenticate(String(values.get("username")).trim(), String(values.get("password")));
    if (!authResult || !authResult.success || !authResult.data) {
      showError("invalidCredentials");
      return;
    }
    const user = authResult.data;
    if (!isLocalDashboardPath(user.redirect)) {
      throw new Error("INVALID_DASHBOARD_REDIRECT");
    }

    // Demo only: Ensure password is never stored
    AwnSession.set(user);
    // entry-effects.js sets data-motion="on" only when motion is allowed (not reduced, not paused).
    const canAnimate = document.body.dataset.motion === "on";
    if (!canAnimate) {
      window.location.assign(user.redirect);
      return;
    }
    // Hold the page for a short confirmation, then leave; the button stays locked until the navigation starts.
    signedIn = true;
    spinner.hidden = true;
    submitButton.setAttribute("aria-busy", "false");
    submitLabel.textContent = translate("signedIn");
    statusMessage.textContent = translate("signedIn");
    setEntryState("success");
    window.setTimeout(() => {
      window.location.assign(user.redirect);
      submitButton.disabled = false;
    }, 700);
  } catch (error) {
    console.error("Sign-in failed", error);
    showError("serviceUnavailable");
  } finally {
    if (!signedIn) setLoading(false);
  }
});

// Coming back with the browser's Back button restores this page from cache: unlock the form again.
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  setEntryState(null);
  setLoading(false);
  statusMessage.textContent = "";
});

passwordToggle.addEventListener("click", () => {
  const isVisible = passwordInput.type === "password";
  passwordInput.type = isVisible ? "text" : "password";
  passwordToggle.setAttribute("aria-pressed", String(isVisible));
  passwordToggle.dataset.i18nAria = isVisible ? "hidePassword" : "showPassword";
  passwordToggle.setAttribute("aria-label", translate(passwordToggle.dataset.i18nAria));
});

// Forgotten password: a request for the school's IT admins (no e-mail or SMS recovery). The answer is the same
// for every username, so the page tells nobody which accounts exist. Demo mode has no server, so no request.
const helpPanel = document.querySelector("[data-password-help]");
const helpForm = document.querySelector("[data-password-help-form]");
const helpError = document.querySelector("[data-password-help-error]");
const helpSubmit = document.querySelector("[data-password-help-submit]");
let helpErrorKey = null;
if (window.AWN_CONFIG?.apiBaseUrl && helpPanel) {
  document.querySelector("[data-password-help-entry]").hidden = false;
  const showHelp = (open) => {
    form.hidden = open;
    document.querySelector(".login-card__heading").hidden = open;
    helpPanel.hidden = !open;
    errorAlert.hidden = true;
    if (open) {
      document.querySelector("[data-password-help-ask]").hidden = false;
      document.querySelector("[data-password-help-done]").hidden = true;
      helpError.hidden = true;
      helpErrorKey = null;
      document.querySelector("#help-username").value = document.querySelector("#username").value.trim();
      document.querySelector("#password-help-title").focus();
    } else {
      document.querySelector("[data-password-help-open]").focus();
    }
  };
  document.querySelector("[data-password-help-open]").addEventListener("click", () => showHelp(true));
  document.querySelector("[data-password-help-close]").addEventListener("click", () => showHelp(false));
  helpForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (helpSubmit.disabled) return;
    const username = String(new FormData(helpForm).get("username") || "").trim();
    const fail = (key) => { helpErrorKey = key; helpError.textContent = translate(key); helpError.hidden = false; };
    if (!username) return fail("helpMissing");
    helpError.hidden = true;
    AwnUI.setBusy(helpSubmit, true);
    helpSubmit.firstElementChild.textContent = translate("helpSending");
    try {
      await AwnHttp.data("/api/auth/password-help", { method: "POST", body: JSON.stringify({ username }), skipUnauthorized: true });
      document.querySelector("[data-password-help-ask]").hidden = true;
      document.querySelector("[data-password-help-done]").hidden = false;
    } catch (error) {
      fail(error?.status === 429 ? "helpBusy" : "helpFailed");
    } finally {
      AwnUI.setBusy(helpSubmit, false);
      helpSubmit.firstElementChild.textContent = translate("helpSubmit");
    }
  });
}

document.querySelector("[data-language-toggle]").addEventListener("click", () => {
  language = language === "ar" ? "en" : "ar";
  renderLanguage();
});

renderLanguage();
if (new URLSearchParams(location.search).get("expired") === "1") showError("sessionExpired");
