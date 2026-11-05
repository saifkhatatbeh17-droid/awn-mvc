# المصادقة في عون

تعمل المصادقة الفعلية في ملف Awn SQL على http://localhost:5065. آخر حالة لإدارة الحسابات والنطاقات والتدقيق والحسابات الستة في [دليل ربط الحسابات](BACKEND-ACCOUNTS-AR.md)، ونتائج سلامة القاعدة والنسخة الاحتياطية في account-link-verification.json.

Authentication/SqlAccountStore.cs يستخدم Microsoft.Data.SqlClient واستعلامات معلّمة المعاملات وتجزئة Identity V3. AuthController يقدّم login وme وlogout. الجلسة Cookie من نوع HttpOnly وSameSite=Strict لمدة 30 دقيقة، مع Secure خارج Development، وتخزين تذكرة على الخادم. الدخول والخروج يتطلبان CSRF. يُراجع الحساب والإسناد والترخيص المؤسسي عند الطلب. الإيقاف أو تغيير الدور يلغي الجلسات، والخروج يمنع إعادة استخدام تذكرته.

بعد خمس محاولات خاطئة يُقفل الحساب 15 دقيقة، مع حد 20 طلب دخول بالدقيقة لكل عنوان اتصال. لا نثق بـX-Forwarded-For قبل إعداد reverse proxy صريح. MemoryTicketStore لعملية واحدة؛ إعادة تشغيل الخادم تُخرج المستخدمين، والتوسع يحتاج جلسات مشتركة ومفاتيح Data Protection وإعداد نشر مناسب.

كلمة مرور الحسابات الستة ضُبطت حسب اختيار المالك؛ ليست كلمة العرض التجريبي، وليست مكتوبة في المصدر. إعداد إنشاء كلمات المرور موجود في .NET User Secrets، وملف الدخول الخاص خارج المشروع حُدث. أوامر التهيئة المحلية InitialAdminSetup وSetAccountPasswords تعمل في Development ومن الطرفية فقط؛ لا توجد نقطة HTTP لتشغيلها.

الواجهات تحتفظ بالعرض التجريبي عبر Awn MVC، بينما APIs الحقيقية تستند إلى جلسة الخادم وصلاحيات SQL، ولا تثق بدور LocalStorage. الوضع المتصل يعرض لوحة الإدارة الأصلية؛ بقية الأدوار ما زالت صفحات حساب مؤقتة حتى ربط وحداتها.

المتطلبات المستقلة قبل النشر العام: حساب SQL خدمة محدود الصلاحيات، HTTPS وشهادة موثوقة بدل TrustServerCertificate، أسرار ومفاتيح وجلسات مستدامة، وتدقيق أمان واختبارات نشر وأحمال مناسبة. لا تمثل هذه المرحلة اكتمال الباك إند أو اعتمادًا تجاريًا.

مصادر المكتبات والحماية: https://www.nuget.org/packages/Microsoft.Data.SqlClient/7.1.1 وhttps://learn.microsoft.com/aspnet/core/security/anti-request-forgery?view=aspnetcore-10.0 . ثُبّت System.Security.Cryptography.Pkcs 10.0.14 لتفادي الإصدارات المتأثرة الموضحة في https://github.com/advisories/GHSA-846f-f764-76mx وhttps://github.com/advisories/GHSA-2fmv-rv2c-59x7 . الاعتماديات محفوظة في packages.lock.json.
