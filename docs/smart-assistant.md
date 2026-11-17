# عونك — المساعد التعليمي الذكي

يظهر للطالب والمعلم والمدير والمشرف وولي الأمر. يتصل بـ **Google Gemini API** (عبر Interactions API والموديل `gemini-3.8-flash` افتراضيًا). لا يقرأ سجلات المدرسة ولا يغيّرها، ولا يرسل بيانات الحساب أو المدرسة تلقائيًا. تُرسل الرسائل التي يكتبها المستخدم وسجل قصير من المحادثة مع `store: false`؛ ولا تُخزّن المحادثة في `localStorage` أو قاعدة بيانات المدرسة.

## التفعيل

الموديل الافتراضي `gemini-3.8-flash` (بديل أحدث وأسرع من `gemini-2.5-flash` المتقادم)، ويمكن تغييره في `SmartAssistant:Model`.
ضع مفتاح Google AI Studio (`GEMINI_API_KEY`) في User Secrets أو في ملف `.env` المحلي (يُقرأ في بيئة Development فقط) أو متغير البيئة `GEMINI_API_KEY` / `SmartAssistant__ApiKey` على الخادم. لا تضعه في JavaScript أو ملفات Git أو المحادثة.

من مجلد المشروع، شغّل بنفسك باستخدام مفتاحك:

```powershell
dotnet user-secrets set "SmartAssistant:ApiKey" "YOUR_GEMINI_API_KEY" --project awn-mvc
```

`GET /api/smart-assistant/status` يعرض `configured` فورًا دون كشف المفتاح. غياب المفتاح يجعل الواجهة توضح عدم التفعيل ولا تُنتج إجابات وهمية. لتوقيف الخدمة: `SmartAssistant:Enabled=false`.

## الاختبارات

- `dotnet run --project tests/smart-assistant/SmartAssistant.Checks.csproj` يفحص النقل والضوابط بمزود HTTP وهمي؛ لا يثبت اتصالًا حيًا بـ Gemini API.
- `node tests/smart-assistant/widget.cjs` يفحص أدوار الواجهة الخمسة (`student`, `teacher`, `principal`, `supervisor`, `parent`) والحجب أثناء المحاولة.
- `node tests/smart-assistant/integration.cjs` يفحص الأدوار ونافذة الاختبار الفعلية وإغلاقه، دون أي نداء مدفوع للموديل.
