export const supportedLocales = ["ar", "en"] as const;

export type Locale = (typeof supportedLocales)[number];
export type TextDirection = "rtl" | "ltr";
export type TranslationValues = Record<string, string | number>;

export const defaultLocale: Locale = "en";

const en = {
  "app.name": "PolyZip",
  "app.tagline": "Hide files. Keep control.",
  "app.localOnly": "Files and passwords stay on this device.",

  "nav.create": "Create",
  "nav.extract": "Extract",
  "nav.textVault": "Hidden text",
  "nav.settings": "Settings",

  "intro.eyebrow": "Local privacy tools",
  "intro.title": "Hide files in plain sight. Keep the key.",
  "intro.summary":
    "Pick an image, PDF, video, or audio file. PolyZip adds an encrypted archive while the cover keeps opening normally. Everything runs on your device.",
  "intro.createAction": "Build a vault",
  "intro.extractAction": "Open a vault",
  "intro.howTitle": "Pack. Send. Unlock.",
  "intro.step.create.title": "Pack the files",
  "intro.step.create.description":
    "Pick a cover, add your files, then lock the vault with a password.",
  "intro.step.send.title": "Send the cover",
  "intro.step.send.description":
    "Download the result and send it as a file or document so messaging apps do not alter it. Share the password another way.",
  "intro.step.extract.title": "Unlock what you need",
  "intro.step.extract.description":
    "Open the file in Extract, check the list, then download only the files you need.",
  "intro.beforeTitle": "Before you lock",
  "intro.fact.local": "Local only: no files or passwords are uploaded.",
  "intro.fact.limit":
    "Up to 500 MiB in supported desktop browsers; 64 MiB elsewhere.",
  "intro.fact.password": "No password recovery. Keep a safe copy of your password.",
  "intro.textTitle": "No cover file?",
  "intro.textDescription":
    "Hide an encrypted message inside visible text, or decode one you received.",
  "intro.textAction": "Open Hidden text",
  "intro.status": "Pick a tool",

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
  "create.localOnly": "Your cover, files, and password stay on this device.",
  "create.filesTotal": "Total:",
  "create.passwordMatch": "passwords match",
  "create.reviewAction": "Review & create",
  "create.type.image": "Image",
  "create.type.pdf": "PDF",
  "create.type.video": "Video",
  "create.type.audio": "Audio",
  "create.description":
    "Add a protected archive to a cover file that still opens normally.",
  "create.coverType": "1. Choose the cover type",
  "create.cover": "Cover file",
  "create.coverHint": "Image, PDF, video, or audio",
  "create.noCover": "No cover selected",
  "create.protectedContent": "Protected content",
  "create.noFiles": "No files added",
  "create.addFiles": "Add files",
  "create.addFolder": "Add folder",
  "create.dropFiles": "Drop files or a folder here",
  "create.passwordProtection": "Encrypt with password",
  "create.encryptedHint": "Encrypts filenames and contents. PolyZip checks both when the vault opens.",
  "create.integrityOnly": "Integrity check only",
  "create.integrityOnlyHint":
    "No password. Changes can be detected, but anyone can extract the files.",
  "create.start": "Create vault",
  "create.reviewTitle": "Review vault",
  "create.hiddenFiles": "Protected content",
  "create.passwordProtected": "Password protected",
  "create.createdVerified": "Vault verified. Download is ready.",
  "create.createdUnverified": "Vault built, but the cover check failed. Do not share this file yet.",
  "create.cover.pdf.title": "PDF document",
  "create.cover.pdf.subtitle": "Still opens as a normal PDF",
  "create.cover.image.title": "Image",
  "create.cover.image.subtitle": "Still opens as a normal image",
  "create.cover.video.title": "Video",
  "create.cover.video.subtitle": "Still plays as a normal video",
  "create.cover.audio.title": "Audio",
  "create.cover.audio.subtitle": "Still plays as a normal audio file",

  "extract.title": "Open vault",
  "extract.description": "Inspect a PolyZip vault or ZIP, then download only what you need.",
  "extract.chooseVault": "Choose a PolyZip vault or ZIP",
  "extract.noVault": "No file selected",
  "extract.vaultDetails": "Vault details",
  "extract.format.v2": "PolyZip V2",
  "extract.format.zip": "Standard ZIP",
  "extract.encrypted": "Encrypted",
  "extract.notEncrypted": "Not encrypted",
  "extract.integrityVerified": "Integrity check passed",
  "extract.archiveIndexed": "ZIP indexed · each file checked on download",
  "extract.unlock": "Unlock vault",
  "extract.unlockHint": "The password stays on this device and is cleared after unlock.",
  "extract.protectedContent": "Protected content",
  "extract.noEntries": "This vault is empty.",
  "extract.exportZip": "Export ZIP",
  "extract.previewUnavailable": "No preview for this file type.",
  "extract.conflict": "If a file exists",
  "extract.conflict.ask": "Ask",
  "extract.conflict.rename": "Rename",
  "extract.conflict.skip": "Skip",
  "extract.conflict.replace": "Replace",
  "extract.conflictDialogTitle": "Existing files",
  "extract.conflictDialogDescription":
    "Choose how files that already exist in the destination should be handled.",
  "extract.extractSelected": "Extract selected",
  "extract.complete": "Download started.",

  "text.title": "Hidden text",
  "text.description": "Encrypt a message and embed it inside visible text.",
  "text.hide": "Hide",
  "text.reveal": "Reveal",
  "text.message": "Message or encoded text",
  "text.decoy": "Visible decoy text",
  "text.process": "Process text",
  "text.output": "Output",

  "settings.title": "Settings",
  "settings.description": "Language, motion, privacy, and local history.",
  "settings.preferences.title": "Preferences",
  "settings.preferences.description": "Saved in this browser only. Nothing syncs.",
  "settings.language.title": "Language",
  "settings.language.description": "Changes the interface language and text direction.",
  "settings.language.ar": "Arabic",
  "settings.language.en": "English",
  "settings.reduceMotion.title": "Reduce motion",
  "settings.reduceMotion.description": "Stops circuit pulses, typing effects, blinking, and hover scrambling.",
  "settings.cleanup.title": "Temporary work-file cleanup",
  "settings.cleanup.description":
    "Removes only PolyZip temporary work data. Downloads are never touched.",
  "settings.cleanup.oneHour": "After 1 hour",
  "settings.cleanup.oneDay": "After 24 hours",
  "settings.cleanup.oneWeek": "After 7 days",
  "settings.cleanup.never": "Never automatically",
  "settings.security.title": "Security and privacy",
  "settings.security.description":
    "PolyZip V2 encrypts and verifies the archive locally. Files and passwords never reach a server.",
  "settings.security.local.title": "Local processing",
  "settings.security.local.description": "Compression, encryption, and extraction run in this browser on your device.",
  "settings.security.password.title": "Passwords are not stored",
  "settings.security.password.description":
    "Fields are cleared after success. The browser may keep memory until it is reused.",
  "settings.history.title": "Recent operations",
  "settings.history.description":
    "Keeps filenames and results for this tab session. Never passwords or file contents.",
  "settings.history.empty": "No operations yet.",
  "settings.history.clear": "Clear history",
  "settings.history.clearLabel": "Clear recent operation history",
  "settings.about.title": "About PolyZip",
  "settings.about.version": "PolyZip Web 2.0",
  "settings.about.platform": "Local encryption and archive tools",
  "settings.saved": "Saved",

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
  "app.tagline": "أخفِ ملفاتك. واحتفظ بالسيطرة.",
  "app.localOnly": "ملفاتك وكلمات المرور تبقى على هذا الجهاز.",

  "nav.create": "إنشاء",
  "nav.extract": "استخراج",
  "nav.textVault": "النص المخفي",
  "nav.settings": "الإعدادات",

  "intro.eyebrow": "أدوات خصوصية محلية",
  "intro.title": "أخفِ ملفاتك على مرأى الجميع. واحتفظ بالمفتاح.",
  "intro.summary":
    "اختر صورة أو PDF أو فيديو أو ملفاً صوتياً. يضيف PolyZip أرشيفاً مشفّراً، ويظل ملف الغطاء قابلاً للفتح كالمعتاد. كل شيء يتم على جهازك.",
  "intro.createAction": "إنشاء خزنة",
  "intro.extractAction": "فتح خزنة",
  "intro.howTitle": "أضف. أرسل. افتح.",
  "intro.step.create.title": "أضف ملفاتك",
  "intro.step.create.description":
    "اختر ملف الغطاء، أضف ملفاتك، ثم شفّر الخزنة بكلمة مرور.",
  "intro.step.send.title": "أرسل ملف الغطاء",
  "intro.step.send.description":
    "نزّل الملف الناتج وأرسله كملف أو مستند حتى لا تعدّله تطبيقات المراسلة. أرسل كلمة المرور بطريقة أخرى.",
  "intro.step.extract.title": "افتح ما تحتاجه",
  "intro.step.extract.description":
    "افتح الملف من صفحة الاستخراج، راجع القائمة، ثم نزّل الملفات المطلوبة فقط.",
  "intro.beforeTitle": "قبل أن تقفل الخزنة",
  "intro.fact.local": "المعالجة محلية؛ لا تُرفع الملفات أو كلمات المرور.",
  "intro.fact.limit":
    "حتى 500 MiB في متصفحات سطح المكتب المدعومة، و64 MiB في غيرها.",
  "intro.fact.password": "لا يمكن استعادة كلمة المرور. احتفظ بنسخة آمنة منها.",
  "intro.textTitle": "لا تريد ملف غطاء؟",
  "intro.textDescription":
    "أخفِ رسالة مشفّرة داخل نص عادي، أو اكشف رسالة وصلتك.",
  "intro.textAction": "فتح النص المخفي",
  "intro.status": "اختر الأداة",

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
  "create.localOnly": "ملف الغطاء والملفات وكلمة المرور تبقى على هذا الجهاز.",
  "create.filesTotal": "الإجمالي:",
  "create.passwordMatch": "كلمتا المرور متطابقتان",
  "create.reviewAction": "مراجعة وإنشاء",
  "create.type.image": "صورة",
  "create.type.pdf": "PDF",
  "create.type.video": "فيديو",
  "create.type.audio": "صوت",
  "create.description": "أضف أرشيفاً محمياً إلى ملف غطاء يظل قابلاً للفتح كالمعتاد.",
  "create.coverType": "1. اختر نوع الغطاء",
  "create.cover": "ملف الغطاء",
  "create.coverHint": "صورة أو PDF أو فيديو أو صوت",
  "create.noCover": "لم يتم اختيار غطاء",
  "create.protectedContent": "المحتوى المحمي",
  "create.noFiles": "لم تتم إضافة ملفات",
  "create.addFiles": "إضافة ملفات",
  "create.addFolder": "إضافة مجلد",
  "create.dropFiles": "أفلت الملفات أو المجلد هنا",
  "create.passwordProtection": "تشفير بكلمة مرور",
  "create.encryptedHint": "يُشفّر أسماء الملفات ومحتواها، ويتحقق منها PolyZip عند فتح الخزنة.",
  "create.integrityOnly": "فحص السلامة فقط",
  "create.integrityOnlyHint": "بلا كلمة مرور. يمكن كشف أي تعديل، لكن يستطيع أي شخص استخراج الملفات.",
  "create.start": "إنشاء الخزنة",
  "create.reviewTitle": "مراجعة الخزنة",
  "create.hiddenFiles": "المحتوى المحمي",
  "create.passwordProtected": "محمية بكلمة مرور",
  "create.createdVerified": "تم فحص الخزنة. التنزيل جاهز.",
  "create.createdUnverified": "تم إنشاء الخزنة، لكن فحص ملف الغطاء فشل. لا ترسل الملف بعد.",
  "create.cover.pdf.title": "مستند PDF",
  "create.cover.pdf.subtitle": "يبقى قابلاً للفتح كملف PDF عادي",
  "create.cover.image.title": "صورة",
  "create.cover.image.subtitle": "تبقى قابلة للفتح كصورة عادية",
  "create.cover.video.title": "فيديو",
  "create.cover.video.subtitle": "يبقى قابلاً للتشغيل كفيديو عادي",
  "create.cover.audio.title": "صوت",
  "create.cover.audio.subtitle": "يبقى قابلاً للتشغيل كملف صوت عادي",

  "extract.title": "فتح خزنة",
  "extract.description": "افحص خزنة PolyZip أو ZIP، ثم نزّل ما تحتاجه فقط.",
  "extract.chooseVault": "اختيار خزنة PolyZip أو ZIP",
  "extract.noVault": "لم يتم اختيار ملف",
  "extract.vaultDetails": "تفاصيل الخزنة",
  "extract.format.v2": "PolyZip V2",
  "extract.format.zip": "ملف ZIP قياسي",
  "extract.encrypted": "مشفرة",
  "extract.notEncrypted": "غير مشفرة",
  "extract.integrityVerified": "فحص السلامة ناجح",
  "extract.archiveIndexed": "تمت فهرسة ZIP · يُفحص كل ملف عند التنزيل",
  "extract.unlock": "فتح الخزنة",
  "extract.unlockHint": "تبقى كلمة المرور على هذا الجهاز وتُمسح بعد فتح الخزنة.",
  "extract.protectedContent": "المحتوى المحمي",
  "extract.noEntries": "هذه الخزنة فارغة.",
  "extract.exportZip": "تصدير ZIP",
  "extract.previewUnavailable": "لا توجد معاينة لهذا النوع.",
  "extract.conflict": "عند وجود ملف بنفس الاسم",
  "extract.conflict.ask": "اسأل",
  "extract.conflict.rename": "إعادة تسمية",
  "extract.conflict.skip": "تخطي",
  "extract.conflict.replace": "استبدال",
  "extract.conflictDialogTitle": "الملفات الموجودة مسبقًا",
  "extract.conflictDialogDescription":
    "اختر كيفية التعامل مع الملفات الموجودة مسبقًا في مكان الحفظ.",
  "extract.extractSelected": "استخراج المحدد",
  "extract.complete": "بدأ التنزيل.",

  "text.title": "النص المخفي",
  "text.description": "شفّر رسالة وادمجها داخل نص يبدو عادياً.",
  "text.hide": "إخفاء",
  "text.reveal": "إظهار",
  "text.message": "الرسالة أو النص المشفر",
  "text.decoy": "نص التمويه الظاهر",
  "text.process": "معالجة النص",
  "text.output": "النتيجة",

  "settings.title": "الإعدادات",
  "settings.description": "اللغة والحركة والخصوصية وسجل الجلسة.",
  "settings.preferences.title": "التفضيلات",
  "settings.preferences.description": "تُحفظ في هذا المتصفح فقط، ولا تتم مزامنتها.",
  "settings.language.title": "اللغة",
  "settings.language.description": "تغيّر لغة الواجهة واتجاه النص.",
  "settings.language.ar": "العربية",
  "settings.language.en": "الإنجليزية",
  "settings.reduceMotion.title": "تقليل الحركة",
  "settings.reduceMotion.description": "يوقف نبضات الدوائر وتأثير الكتابة والوميض وتشويش النص عند المرور.",
  "settings.cleanup.title": "تنظيف ملفات العمل المؤقتة",
  "settings.cleanup.description":
    "يحذف بيانات العمل المؤقتة الخاصة بـ PolyZip فقط، ولا يلمس الملفات المنزّلة.",
  "settings.cleanup.oneHour": "بعد ساعة",
  "settings.cleanup.oneDay": "بعد 24 ساعة",
  "settings.cleanup.oneWeek": "بعد 7 أيام",
  "settings.cleanup.never": "عدم التنظيف التلقائي",
  "settings.security.title": "الأمان والخصوصية",
  "settings.security.description":
    "يشفّر PolyZip V2 الأرشيف ويتحقق من سلامته محلياً. لا تصل الملفات أو كلمات المرور إلى خادم.",
  "settings.security.local.title": "معالجة محلية",
  "settings.security.local.description": "تعمل عمليات الضغط والتشفير والاستخراج داخل المتصفح على هذا الجهاز.",
  "settings.security.password.title": "لا تُخزّن كلمات المرور",
  "settings.security.password.description": "تُمسح من الحقول بعد نجاح العملية. قد تبقى في الذاكرة إلى أن يعيد المتصفح استخدامها.",
  "settings.history.title": "العمليات الأخيرة",
  "settings.history.description":
    "يسجل أسماء الملفات والنتائج خلال هذه الجلسة فقط، ولا يسجل كلمات المرور أو المحتوى.",
  "settings.history.empty": "لا توجد عمليات بعد.",
  "settings.history.clear": "مسح السجل",
  "settings.history.clearLabel": "مسح سجل العمليات الأخيرة",
  "settings.about.title": "حول PolyZip",
  "settings.about.version": "PolyZip Web 2.0",
  "settings.about.platform": "تشفير وأرشفة محلية داخل المتصفح",
  "settings.saved": "تم الحفظ",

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
