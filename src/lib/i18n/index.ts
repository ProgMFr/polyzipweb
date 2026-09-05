export const supportedLocales = ["ar", "en"] as const;

export type Locale = (typeof supportedLocales)[number];
export type TextDirection = "rtl" | "ltr";
export type TranslationValues = Record<string, string | number>;

export const defaultLocale: Locale = "ar";

const en = {
  "app.name": "PolyZip",
  "app.tagline": "Private files, protected in your browser",
  "app.localOnly": "Your passwords and file contents never leave this device.",

  "nav.create": "Create",
  "nav.extract": "Extract",
  "nav.textVault": "Hidden text",
  "nav.settings": "Settings",

  "intro.eyebrow": "Quick start",
  "intro.title": "Protect files locally. Open them with PolyZip.",
  "intro.summary":
    "Create an authenticated vault inside an image, PDF, video, or audio file. The cover, protected files, and password are processed in this browser.",
  "intro.createAction": "Create a vault",
  "intro.extractAction": "Open a vault",
  "intro.howTitle": "How to use PolyZip",
  "intro.step.create.title": "Create the vault",
  "intro.step.create.description":
    "Choose a cover, add the files you want to protect, and set a password.",
  "intro.step.send.title": "Save and send it",
  "intro.step.send.description":
    "Download the finished vault. Send it as a file or document so another app does not modify it. Share the password separately.",
  "intro.step.extract.title": "Open and extract",
  "intro.step.extract.description":
    "In Extract, choose the vault, enter its password, verify the archive, and download the files you need.",
  "intro.beforeTitle": "Before you start",
  "intro.fact.local": "Files and passwords are not uploaded.",
  "intro.fact.limit":
    "Supported desktop browsers can process up to 500 MiB of hidden files. Other browsers use a 64 MiB limit.",
  "intro.fact.password": "PolyZip cannot recover a forgotten password.",
  "intro.textTitle": "Protect a message instead",
  "intro.textDescription":
    "Use Hidden text when you need to hide or reveal a message without creating a file vault.",
  "intro.textAction": "Use Hidden text",
  "intro.status": "Choose a workflow",

  "common.choose": "Choose",
  "common.cancel": "Cancel",
  "common.continue": "Continue",
  "common.close": "Close",
  "common.clear": "Clear",
  "common.copy": "Copy",
  "common.copied": "Copied",
  "common.paste": "Paste",
  "common.remove": "Remove",
  "common.download": "Download",
  "common.openFolder": "Open folder",
  "common.search": "Search files",
  "common.selectAll": "Select all",
  "common.clearSelection": "Clear selection",
  "common.files": "files",
  "common.entries": "entries",
  "common.selected": "selected",
  "common.folder": "Folder",
  "common.file": "File",
  "common.password": "Password",
  "common.confirmPassword": "Confirm password",
  "common.showPassword": "Show password",
  "common.hidePassword": "Hide password",
  "common.destination": "Destination",
  "common.security": "Security",
  "common.output": "Output",
  "common.preview": "Preview",
  "common.sort": "Sort",
  "common.retry": "Try again",
  "common.none": "None",
  "common.unknown": "Unknown",
  "common.notAvailable": "Not available",

  "create.title": "Create vault",
  "create.typeLabel": "Type:",
  "create.coverTitle": "Cover",
  "create.selectedFile": "Selected file:",
  "create.protectionTitle": "Protection",
  "create.manifestTitle": "Files",
  "create.typeColumn": "Type",
  "create.nameColumn": "Name",
  "create.sizeColumn": "Size",
  "create.changeCover": "Change",
  "create.localOnly": "Files are processed locally. Nothing is uploaded.",
  "create.filesTotal": "Total:",
  "create.inputLimit": "{{limit}} hidden files · 64 MiB cover",
  "create.passwordMatch": "passwords match",
  "create.reviewAction": "Review & create",
  "create.type.image": "Image",
  "create.type.pdf": "PDF",
  "create.type.video": "Video",
  "create.type.audio": "Audio",
  "create.description":
    "Build a V2 vault with authenticated encryption inside a normal cover file.",
  "create.coverType": "1. Choose the cover type",
  "create.cover": "Cover file",
  "create.coverHint": "PDF, image, video, or audio",
  "create.noCover": "No cover selected",
  "create.protectedContent": "Protected content",
  "create.noFiles": "No files added",
  "create.addFiles": "Add files",
  "create.addFolder": "Add folder",
  "create.dropFiles": "Drop files or a folder here",
  "create.passwordProtection": "Password protection",
  "create.encryptedHint": "The complete archive is encrypted and authenticated.",
  "create.integrityOnly": "Integrity only",
  "create.integrityOnlyHint":
    "The ZIP payload will include an integrity checksum but no password.",
  "create.start": "Create vault",
  "create.reviewTitle": "Review vault",
  "create.hiddenFiles": "Protected content",
  "create.passwordProtected": "Password protected",
  "create.createdVerified": "Vault created. Your download is ready.",
  "create.createdUnverified": "Vault created, but cover verification needs attention.",
  "create.cover.pdf.title": "PDF document",
  "create.cover.pdf.subtitle": "Ideal for private documents",
  "create.cover.image.title": "Image",
  "create.cover.image.subtitle": "Best for everyday sharing",
  "create.cover.video.title": "Video",
  "create.cover.video.subtitle": "A larger natural cover",
  "create.cover.audio.title": "Audio",
  "create.cover.audio.subtitle": "A discreet media cover",

  "extract.title": "Inspect and extract",
  "extract.description": "Inspect the vault before choosing exactly what to recover.",
  "extract.chooseVault": "Choose a vault or ZIP",
  "extract.noVault": "No file selected",
  "extract.vaultDetails": "Vault details",
  "extract.format.v2": "PolyZip V2",
  "extract.format.zip": "Standard ZIP",
  "extract.encrypted": "Encrypted",
  "extract.notEncrypted": "Not encrypted",
  "extract.integrityVerified": "Integrity verified",
  "extract.archiveIndexed": "Archive indexed · checksums checked on extraction",
  "extract.unlock": "Unlock",
  "extract.unlockHint": "The password is used locally and cleared from the form after unlocking.",
  "extract.protectedContent": "Protected content",
  "extract.noEntries": "No archive entries",
  "extract.exportZip": "Export ZIP",
  "extract.previewUnavailable": "Preview is not available for this file type.",
  "extract.conflict": "If a file exists",
  "extract.conflict.ask": "Ask",
  "extract.conflict.rename": "Rename",
  "extract.conflict.skip": "Skip",
  "extract.conflict.replace": "Replace",
  "extract.conflictDialogTitle": "Existing files",
  "extract.conflictDialogDescription":
    "Choose how files that already exist in the destination should be handled.",
  "extract.extractSelected": "Extract selected",
  "extract.complete": "Operation completed",

  "text.title": "Hidden text",
  "text.description": "Hide a short encrypted message inside normal-looking text.",
  "text.hide": "Hide",
  "text.reveal": "Reveal",
  "text.message": "Message or encoded text",
  "text.decoy": "Visible decoy text",
  "text.process": "Process text",
  "text.output": "Output",

  "settings.title": "Settings",
  "settings.description": "Language, accessibility, privacy, and session preferences.",
  "settings.preferences.title": "Preferences",
  "settings.preferences.description": "These choices are stored only in this browser.",
  "settings.language.title": "Language",
  "settings.language.description": "Choose the interface language and reading direction.",
  "settings.language.ar": "Arabic",
  "settings.language.en": "English",
  "settings.reduceMotion.title": "Reduce motion",
  "settings.reduceMotion.description": "Keep the circuit background static and disable terminal typing, blinking, and tab text scrambling.",
  "settings.cleanup.title": "Temporary work-file cleanup",
  "settings.cleanup.description":
    "Applies only to app-owned temporary browser data. Downloaded and extracted user files are never deleted automatically.",
  "settings.cleanup.oneHour": "After 1 hour",
  "settings.cleanup.oneDay": "After 24 hours",
  "settings.cleanup.oneWeek": "After 7 days",
  "settings.cleanup.never": "Never automatically",
  "settings.security.title": "Security and privacy",
  "settings.security.description":
    "Vaults use the authenticated PolyZip V2 format. Processing happens locally in your browser; passwords and file contents are not uploaded.",
  "settings.security.local.title": "Local processing",
  "settings.security.local.description": "Archive and text operations run on this device.",
  "settings.security.password.title": "Passwords are not saved",
  "settings.security.password.description":
    "Password fields are cleared after a successful operation. JavaScript cannot guarantee secure memory erasure.",
  "settings.history.title": "Recent operations",
  "settings.history.description":
    "Session-only filenames and status; passwords and content are never recorded.",
  "settings.history.empty": "No operations in this session.",
  "settings.history.clear": "Clear history",
  "settings.history.clearLabel": "Clear recent operation history",
  "settings.about.title": "About PolyZip",
  "settings.about.version": "PolyZip Web 2.0",
  "settings.about.platform": "Private, browser-based archive tools",
  "settings.saved": "Preference saved",

  "operation.kind.create": "Created",
  "operation.kind.extract": "Extracted",
  "operation.kind.export": "Exported",
  "operation.status.completed": "Completed",
  "operation.status.failed": "Failed",
  "operation.status.cancelled": "Cancelled",
  "operation.stage.idle": "Preparing operation",
  "operation.stage.analyzing": "Analyzing file",
  "operation.stage.compressing": "Compressing files",
  "operation.stage.authenticating": "Verifying integrity",
  "operation.stage.encrypting": "Encrypting archive",
  "operation.stage.decrypting": "Decrypting archive",
  "operation.stage.readingArchive": "Reading archive",
  "operation.stage.extracting": "Extracting files",
  "operation.stage.finalizing": "Finalizing output",
  "operation.stage.cancelled": "Cancelling operation",
  "operation.stage.completed": "Operation completed",
  "operation.cancel": "Cancel operation",

  "password.strength.label": "Password strength: {{strength}}",
  "password.strength.weak": "Weak",
  "password.strength.fair": "Fair",
  "password.strength.strong": "Strong",

  "error.generic": "Operation failed.",
  "error.coverRequired": "Choose a cover file.",
  "error.filesRequired": "Add at least one protected file.",
  "error.destinationRequired": "Choose a destination.",
  "error.passwordRequired": "Enter a password.",
  "error.passwordTooShort": "Use a password with at least 8 characters.",
  "error.passwordMismatch": "Password confirmation does not match.",
  "error.textRequired": "Enter text and a password.",
  "error.wrongPassword": "The password is incorrect or the vault was modified.",
  "error.unsupportedFile": "This file format is not supported.",
  "error.notEnoughMemory": "This operation needs more available browser memory.",
  "error.cancelled": "The operation was cancelled.",

  "units.byte": "B",
  "units.kilobyte": "KB",
  "units.megabyte": "MB",
  "units.gigabyte": "GB",
  "units.terabyte": "TB",
} as const;

export type TranslationKey = keyof typeof en;

const ar = {
  "app.name": "PolyZip",
  "app.tagline": "ملفاتك الخاصة محمية داخل متصفحك",
  "app.localOnly": "لا تغادر كلمات المرور أو محتويات الملفات هذا الجهاز.",

  "nav.create": "إنشاء",
  "nav.extract": "استخراج",
  "nav.textVault": "النص المخفي",
  "nav.settings": "الإعدادات",

  "intro.eyebrow": "بدء سريع",
  "intro.title": "احمِ ملفاتك محلياً وافتحها باستخدام PolyZip.",
  "intro.summary":
    "أنشئ خزنة موثّقة داخل صورة أو ملف PDF أو فيديو أو ملف صوتي. تتم معالجة ملف الغطاء والملفات المحمية وكلمة المرور داخل هذا المتصفح.",
  "intro.createAction": "إنشاء خزنة",
  "intro.extractAction": "فتح خزنة",
  "intro.howTitle": "طريقة استخدام PolyZip",
  "intro.step.create.title": "أنشئ الخزنة",
  "intro.step.create.description":
    "اختر ملف غطاء، ثم أضف الملفات التي تريد حمايتها وحدد كلمة مرور.",
  "intro.step.send.title": "احفظها وأرسلها",
  "intro.step.send.description":
    "نزّل الخزنة المكتملة وأرسلها كملف أو مستند حتى لا يعدّلها تطبيق آخر. أرسل كلمة المرور عبر وسيلة منفصلة.",
  "intro.step.extract.title": "افتح الملفات واستخرجها",
  "intro.step.extract.description":
    "من صفحة الاستخراج اختر الخزنة، وأدخل كلمة المرور، وتحقق من الأرشيف، ثم نزّل الملفات المطلوبة.",
  "intro.beforeTitle": "قبل البدء",
  "intro.fact.local": "لا يتم رفع الملفات أو كلمات المرور.",
  "intro.fact.limit":
    "يمكن للمتصفحات المكتبية المدعومة معالجة ما يصل إلى 500 MiB من الملفات المخفية. تستخدم المتصفحات الأخرى حداً قدره 64 MiB.",
  "intro.fact.password": "لا يمكن لـ PolyZip استعادة كلمة مرور منسية.",
  "intro.textTitle": "حماية رسالة بدلاً من الملفات",
  "intro.textDescription":
    "استخدم النص المخفي عندما تريد إخفاء رسالة أو كشفها دون إنشاء خزنة ملفات.",
  "intro.textAction": "استخدام النص المخفي",
  "intro.status": "اختر طريقة الاستخدام",

  "common.choose": "اختيار",
  "common.cancel": "إلغاء",
  "common.continue": "متابعة",
  "common.close": "إغلاق",
  "common.clear": "مسح",
  "common.copy": "نسخ",
  "common.copied": "تم النسخ",
  "common.paste": "لصق",
  "common.remove": "إزالة",
  "common.download": "تنزيل",
  "common.openFolder": "فتح المجلد",
  "common.search": "البحث في الملفات",
  "common.selectAll": "تحديد الكل",
  "common.clearSelection": "إلغاء التحديد",
  "common.files": "ملفات",
  "common.entries": "عناصر",
  "common.selected": "محدد",
  "common.folder": "مجلد",
  "common.file": "ملف",
  "common.password": "كلمة المرور",
  "common.confirmPassword": "تأكيد كلمة المرور",
  "common.showPassword": "إظهار كلمة المرور",
  "common.hidePassword": "إخفاء كلمة المرور",
  "common.destination": "مكان الحفظ",
  "common.security": "الحماية",
  "common.output": "النتيجة",
  "common.preview": "معاينة",
  "common.sort": "ترتيب",
  "common.retry": "حاول مرة أخرى",
  "common.none": "لا يوجد",
  "common.unknown": "غير معروف",
  "common.notAvailable": "غير متاح",

  "create.title": "إنشاء خزنة",
  "create.typeLabel": "النوع:",
  "create.coverTitle": "الغطاء",
  "create.selectedFile": "الملف المحدد:",
  "create.protectionTitle": "الحماية",
  "create.manifestTitle": "الملفات",
  "create.typeColumn": "النوع",
  "create.nameColumn": "الاسم",
  "create.sizeColumn": "الحجم",
  "create.changeCover": "تغيير",
  "create.localOnly": "تُعالج الملفات محلياً. لا يتم رفع أي شيء.",
  "create.filesTotal": "الإجمالي:",
  "create.inputLimit": "ملفات مخفية {{limit}} · غلاف 64 MiB",
  "create.passwordMatch": "كلمتا المرور متطابقتان",
  "create.reviewAction": "مراجعة وإنشاء",
  "create.type.image": "صورة",
  "create.type.pdf": "PDF",
  "create.type.video": "فيديو",
  "create.type.audio": "صوت",
  "create.description": "أنشئ خزنة V2 بتشفير موثق داخل ملف غطاء عادي.",
  "create.coverType": "1. اختر نوع الغطاء",
  "create.cover": "ملف الغطاء",
  "create.coverHint": "PDF أو صورة أو فيديو أو صوت",
  "create.noCover": "لم يتم اختيار غطاء",
  "create.protectedContent": "المحتوى المحمي",
  "create.noFiles": "لم تتم إضافة ملفات",
  "create.addFiles": "إضافة ملفات",
  "create.addFolder": "إضافة مجلد",
  "create.dropFiles": "أفلت الملفات أو المجلد هنا",
  "create.passwordProtection": "الحماية بكلمة مرور",
  "create.encryptedHint": "يتم تشفير الأرشيف بالكامل والتحقق من سلامته.",
  "create.integrityOnly": "فحص السلامة فقط",
  "create.integrityOnlyHint": "سيحتوي ملف ZIP على فحص سلامة دون كلمة مرور.",
  "create.start": "إنشاء الخزنة",
  "create.reviewTitle": "مراجعة الخزنة",
  "create.hiddenFiles": "المحتوى المحمي",
  "create.passwordProtected": "محمية بكلمة مرور",
  "create.createdVerified": "تم إنشاء الخزنة. التنزيل جاهز.",
  "create.createdUnverified": "تم إنشاء الخزنة، لكن التحقق من ملف الغطاء يحتاج إلى انتباه.",
  "create.cover.pdf.title": "مستند PDF",
  "create.cover.pdf.subtitle": "مثالي للمستندات الخاصة",
  "create.cover.image.title": "صورة",
  "create.cover.image.subtitle": "الأفضل للمشاركة اليومية",
  "create.cover.video.title": "فيديو",
  "create.cover.video.subtitle": "غطاء طبيعي بسعة أكبر",
  "create.cover.audio.title": "صوت",
  "create.cover.audio.subtitle": "غطاء وسائط غير لافت",

  "extract.title": "فحص واستخراج الملفات",
  "extract.description": "افحص الخزنة ثم اختر الملفات التي تريد استعادتها.",
  "extract.chooseVault": "اختيار خزنة أو ملف ZIP",
  "extract.noVault": "لم يتم اختيار ملف",
  "extract.vaultDetails": "تفاصيل الخزنة",
  "extract.format.v2": "PolyZip V2",
  "extract.format.zip": "ملف ZIP قياسي",
  "extract.encrypted": "مشفرة",
  "extract.notEncrypted": "غير مشفرة",
  "extract.integrityVerified": "تم التحقق من السلامة",
  "extract.archiveIndexed": "تمت فهرسة الأرشيف · تُفحص السلامة عند الاستخراج",
  "extract.unlock": "فتح الخزنة",
  "extract.unlockHint": "تُستخدم كلمة المرور محلياً وتُمسح من الحقل بعد فتح الخزنة.",
  "extract.protectedContent": "المحتوى المحمي",
  "extract.noEntries": "لا توجد ملفات داخل الخزنة",
  "extract.exportZip": "تصدير ZIP",
  "extract.previewUnavailable": "المعاينة غير متاحة لهذا النوع من الملفات.",
  "extract.conflict": "عند وجود ملف بنفس الاسم",
  "extract.conflict.ask": "اسأل",
  "extract.conflict.rename": "إعادة تسمية",
  "extract.conflict.skip": "تخطي",
  "extract.conflict.replace": "استبدال",
  "extract.conflictDialogTitle": "الملفات الموجودة مسبقًا",
  "extract.conflictDialogDescription":
    "اختر كيفية التعامل مع الملفات الموجودة مسبقًا في مكان الحفظ.",
  "extract.extractSelected": "استخراج المحدد",
  "extract.complete": "اكتملت العملية",

  "text.title": "النص المخفي",
  "text.description": "أخفِ رسالة قصيرة مشفرة داخل نص يبدو عاديًا.",
  "text.hide": "إخفاء",
  "text.reveal": "إظهار",
  "text.message": "الرسالة أو النص المشفر",
  "text.decoy": "نص التمويه الظاهر",
  "text.process": "معالجة النص",
  "text.output": "النتيجة",

  "settings.title": "الإعدادات",
  "settings.description": "اللغة وإمكانية الوصول والخصوصية وتفضيلات الجلسة.",
  "settings.preferences.title": "التفضيلات",
  "settings.preferences.description": "تُحفظ هذه الخيارات في هذا المتصفح فقط.",
  "settings.language.title": "اللغة",
  "settings.language.description": "اختر لغة الواجهة واتجاه القراءة.",
  "settings.language.ar": "العربية",
  "settings.language.en": "الإنجليزية",
  "settings.reduceMotion.title": "تقليل الحركة",
  "settings.reduceMotion.description": "إبقاء خلفية الدوائر ثابتة وإيقاف الكتابة المتحركة والوميض وتأثير تبديل أحرف التبويبات.",
  "settings.cleanup.title": "تنظيف ملفات العمل المؤقتة",
  "settings.cleanup.description":
    "ينطبق فقط على بيانات المتصفح المؤقتة الخاصة بالتطبيق. لا تُحذف الملفات التي نزّلها أو استخرجها المستخدم تلقائيًا.",
  "settings.cleanup.oneHour": "بعد ساعة",
  "settings.cleanup.oneDay": "بعد 24 ساعة",
  "settings.cleanup.oneWeek": "بعد 7 أيام",
  "settings.cleanup.never": "عدم التنظيف التلقائي",
  "settings.security.title": "الأمان والخصوصية",
  "settings.security.description":
    "تستخدم الخزن صيغة PolyZip V2 الموثقة. تتم المعالجة محليًا داخل متصفحك ولا تُرفع كلمات المرور أو محتويات الملفات.",
  "settings.security.local.title": "معالجة محلية",
  "settings.security.local.description": "تعمل عمليات الأرشيف والنص على هذا الجهاز.",
  "settings.security.password.title": "لا تُحفظ كلمات المرور",
  "settings.security.password.description": "تُمسح حقول كلمات المرور بعد نجاح العملية. لا تضمن JavaScript محواً آمناً للذاكرة.",
  "settings.history.title": "العمليات الأخيرة",
  "settings.history.description":
    "أسماء الملفات والحالة لهذه الجلسة فقط؛ لا يتم تسجيل كلمات المرور أو المحتوى.",
  "settings.history.empty": "لا توجد عمليات في هذه الجلسة.",
  "settings.history.clear": "مسح السجل",
  "settings.history.clearLabel": "مسح سجل العمليات الأخيرة",
  "settings.about.title": "حول PolyZip",
  "settings.about.version": "PolyZip Web 2.0",
  "settings.about.platform": "أدوات أرشيف خاصة تعمل داخل المتصفح",
  "settings.saved": "تم حفظ التفضيل",

  "operation.kind.create": "إنشاء",
  "operation.kind.extract": "استخراج",
  "operation.kind.export": "تصدير",
  "operation.status.completed": "مكتملة",
  "operation.status.failed": "فشلت",
  "operation.status.cancelled": "أُلغيت",
  "operation.stage.idle": "جارٍ تحضير العملية",
  "operation.stage.analyzing": "جارٍ تحليل الملف",
  "operation.stage.compressing": "جارٍ ضغط الملفات",
  "operation.stage.authenticating": "جارٍ التحقق من السلامة",
  "operation.stage.encrypting": "جارٍ تشفير الأرشيف",
  "operation.stage.decrypting": "جارٍ فك تشفير الأرشيف",
  "operation.stage.readingArchive": "جارٍ قراءة الأرشيف",
  "operation.stage.extracting": "جارٍ استخراج الملفات",
  "operation.stage.finalizing": "جارٍ إنهاء الملف الناتج",
  "operation.stage.cancelled": "جارٍ إلغاء العملية",
  "operation.stage.completed": "اكتملت العملية",
  "operation.cancel": "إلغاء العملية",

  "password.strength.label": "قوة كلمة المرور: {{strength}}",
  "password.strength.weak": "ضعيفة",
  "password.strength.fair": "متوسطة",
  "password.strength.strong": "قوية",

  "error.generic": "فشلت العملية.",
  "error.coverRequired": "اختر ملف غطاء.",
  "error.filesRequired": "أضف ملفًا محميًا واحدًا على الأقل.",
  "error.destinationRequired": "اختر مكان الحفظ.",
  "error.passwordRequired": "أدخل كلمة المرور.",
  "error.passwordTooShort": "استخدم كلمة مرور من 8 أحرف على الأقل.",
  "error.passwordMismatch": "تأكيد كلمة المرور غير مطابق.",
  "error.textRequired": "أدخل النص وكلمة المرور.",
  "error.wrongPassword": "كلمة المرور غير صحيحة أو تم تعديل الخزنة.",
  "error.unsupportedFile": "صيغة الملف هذه غير مدعومة.",
  "error.notEnoughMemory": "تحتاج هذه العملية إلى ذاكرة أكبر متاحة للمتصفح.",
  "error.cancelled": "تم إلغاء العملية.",

  "units.byte": "بايت",
  "units.kilobyte": "ك.ب",
  "units.megabyte": "م.ب",
  "units.gigabyte": "ج.ب",
  "units.terabyte": "ت.ب",
} satisfies Record<TranslationKey, string>;

export const dictionaries: Readonly<
  Record<Locale, Readonly<Record<TranslationKey, string>>>
> = { ar, en };

export type Translator = (key: TranslationKey | string, values?: TranslationValues) => string;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && supportedLocales.includes(value as Locale);
}

export function getTextDirection(locale: Locale): TextDirection {
  return locale === "ar" ? "rtl" : "ltr";
}

export function translate(
  locale: Locale,
  key: TranslationKey | string,
  values: TranslationValues = {},
): string {
  const knownKey = key as TranslationKey;
  const template = dictionaries[locale][knownKey] ?? dictionaries.en[knownKey] ?? key;

  return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) => {
    const value = values[name];
    return value === undefined ? match : String(value);
  });
}

export function createTranslator(locale: Locale): Translator {
  return (key, values) => translate(locale, key, values);
}

export function formatNumber(locale: Locale, value: number): string {
  return new Intl.NumberFormat(locale === "ar" ? "ar-IQ" : "en-US").format(value);
}

export function formatDateTime(
  locale: Locale,
  value: Date | number | string,
  options: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    timeStyle: "short",
  },
): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-IQ" : "en-US", options).format(date);
}

export function formatFileSize(locale: Locale, bytes: number): string {
  const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const units: TranslationKey[] = [
    "units.byte",
    "units.kilobyte",
    "units.megabyte",
    "units.gigabyte",
    "units.terabyte",
  ];
  const unitIndex = Math.min(
    safeBytes === 0 ? 0 : Math.floor(Math.log(safeBytes) / Math.log(1024)),
    units.length - 1,
  );
  const amount = safeBytes / 1024 ** unitIndex;
  const formatted = new Intl.NumberFormat(locale === "ar" ? "ar-IQ" : "en-US", {
    maximumFractionDigits: unitIndex === 0 ? 0 : 1,
  }).format(amount);

  return `${formatted} ${translate(locale, units[unitIndex])}`;
}
