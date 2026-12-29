/**
 * Website localization builder and CI verifier (translation slice S6; scratch/global-node/DESIGN-translation-fable.md §4, §7).
 *
 * Source of truth:
 * - English pages live in apps/website/<page>.html.
 * - Per-language pages live under apps/website-src/content/<lang>/<page>.html, each carrying `<!-- source-hash: <16-hex> -->`
 *   which records the content hash of the English page it was drafted from.
 * - Generated per-language pages are written to apps/website/<lang>/<page>.html. They are never hand-edited.
 *
 * Features:
 * - <html lang="..."> on every page.
 * - <link rel="alternate" hreflang="..."> for all 25 variants + x-default (26 tags total).
 * - Language row in the footer with all 25 languages in their own native names.
 * - RTL direction (`dir="rtl"` on <body>) for Arabic, Persian and Urdu.
 * - Outdated translation detection ("This page is newer in English." banner linking to English).
 * - A "Machine translation. Read the English original →" line on every translated page (MACHINE_WORDS), above the stale banner.
 * - Legal pages banner mechanism ("This is a translation to help you read it. The English version, dated <date>, is the one that applies.")
 *   with no legal translations shipped in this slice.
 * - Relative link rewrites: links to translated pages remain in <lang>/, links to untranslated pages (like legal) link to English.
 * - Asset path rewrites: relative paths (style.css, bean.png, fonts/, main.js, assets/ in src and in every srcset candidate) adjust for <lang>/ subdirectories.
 * - The Android download (beanpool.org/android): version, address, size and digest from apps/website-src/android-apk.json.
 * - The sign-in return pages (apps/website/auth/*.html and apps/pwa/public/auth/facebook.html): generated from
 *   apps/website-src/auth/bounce.html, packages/beanpool-core/src/auth-bounce-words.ts and core's catalogs; each page picks its
 *   language when it opens (see "Sign-in return pages" below).
 *
 * Modes:
 *   node scripts/website-build.mjs            Builds all pages from apps/website-src/content/ into apps/website/<lang>/
 *   node scripts/website-build.mjs --check    Verifies generated files match build output and check rules
 *   node scripts/website-build.mjs --draft <lang>  Prepares/refreshes apps/website-src/content/<lang>/ from current English
 *   node scripts/website-build.mjs --mark-current <lang> <page>  Records current English hash on that translated page
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const WEBSITE_DIR = path.join(REPO_ROOT, 'apps', 'website');
const CONTENT_DIR = path.join(REPO_ROOT, 'apps', 'website-src', 'content');

export const GUIDE_LANGS = Object.freeze([
    'es', 'pt', 'hi', 'bn', 'fr', 'ar', 'id', 'ru',
    'zh-Hans', 'zh-Hant', 'it', 'de', 'tr', 'sw', 'ml', 'ta',
    'uk', 'ur', 'fa', 'vi', 'el', 'fil', 'ja', 'ko'
]);

export const LANGS = Object.freeze(['en', ...GUIDE_LANGS]);

export const RTL_LANGS = Object.freeze(['ar', 'fa', 'ur']);

export const LANGUAGE_NAMES = Object.freeze({
    en: 'English', es: 'Español', pt: 'Português', hi: 'हिन्दी', bn: 'বাংলা', fr: 'Français', ar: 'العربية',
    id: 'Bahasa Indonesia', ru: 'Русский', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文', it: 'Italiano', de: 'Deutsch',
    tr: 'Türkçe', sw: 'Kiswahili', ml: 'മലയാളം', ta: 'தமிழ்', uk: 'Українська', ur: 'اردو', fa: 'فارسی',
    vi: 'Tiếng Việt', el: 'Ελληνικά', fil: 'Filipino', ja: '日本語', ko: '한국어',
});

/** Top-level pages published on the website that have translated versions. */
export const TRANSLATED_PAGES = Object.freeze([
    'index.html',
    'getting-started.html',
    'global.html',
    'android.html',
    'start.html',
    'help.html',
    'post-extraction.html',
    'rules.html',
    'safety.html',
    'status.html',
    '404.html'
]);

/** Legal pages on the website: banner mechanism built, but translations deferred until lawyer's text is final. */
export const LEGAL_PAGES = Object.freeze([
    'privacy.html',
    'terms.html',
    'data-deletion.html'
]);

export const ALL_PAGES = Object.freeze([...TRANSLATED_PAGES, ...LEGAL_PAGES]);

/**
 * Device detection snippet shared between global.html, index.html and 404.html (global-direct).
 * Identifies iOS (including iPadOS reporting as Mac with touch) and Android.
 */
export const DEVICE_DETECTION_CODE = [
    "var ua = navigator.userAgent || '';",
    "var isIOS = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);",
    "var isAndroid = !isIOS && /android/i.test(ua);"
].join('\n');

/**
 * Inline script for index.html and 404.html: on a computer, sends Door 1 straight to global.beanpool.org with the page's lang
 * and hides the browser line under it. Phones keep the language's own /global.
 */
export const GLOBAL_DIRECT_SCRIPT = `                    <script>
                    // On a computer, the yellow button goes straight to the global community and the browser line is hidden.
                    (function () {
                        var ua = navigator.userAgent || '';
                        var isIOS = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
                        var isAndroid = !isIOS && /android/i.test(ua);
                        if (!isIOS && !isAndroid) {
                            var btn = document.querySelector('.hero-door a.btn-primary');
                            var browserLine = document.querySelector('.hero-door .door-browser');
                            var lang = (document.documentElement && document.documentElement.lang) || 'en';
                            if (btn) btn.href = lang === 'en' ? 'https://global.beanpool.org' : 'https://global.beanpool.org/?lang=' + encodeURIComponent(lang);
                            if (browserLine) browserLine.hidden = true;
                        }
                    })();
                    </script>`;

/** Accessible name words for the top menu language selector per language. */
export const CHOOSE_LANGUAGE_WORDS = Object.freeze({
    en: 'Choose language',
    es: 'Elegir idioma',
    pt: 'Escolher idioma',
    hi: 'भाषा चुनें',
    bn: 'ভাষা নির্বাচন করুন',
    fr: 'Choisir la langue',
    ar: 'اختر اللغة',
    id: 'Pilih bahasa',
    ru: 'Выбрать язык',
    'zh-Hans': '选择语言',
    'zh-Hant': '選擇語言',
    it: 'Scegli la lingua',
    de: 'Sprache wählen',
    tr: 'Dil seçin',
    sw: 'Chagua lugha',
    ml: 'ഭാഷ തിരഞ്ഞെടുക്കുക',
    ta: 'மொழியைத் தேர்ந்தெடுக்கவும்',
    uk: 'Вибрати мову',
    ur: 'زبان منتخب کریں',
    fa: 'انتخاب زبان',
    vi: 'Chọn ngôn ngữ',
    el: 'Επιλογή γλώσσας',
    fil: 'Pumili ng wika',
    ja: '言語を選択',
    ko: '언어 선택',
});

/** Stale translation notice words per language. */
export const STALE_WORDS = Object.freeze({
    en: { note: 'This page is newer in English.', link: 'Read the current English version →' },
    es: { note: 'Esta página es más reciente en inglés.', link: 'Leer la versión actual en inglés →' },
    pt: { note: 'Esta página é mais recente em inglês.', link: 'Ler a versão atual em inglês →' },
    hi: { note: 'यह पृष्ठ अंग्रेज़ी में नया है।', link: 'वर्तमान अंग्रेज़ी संस्करण पढ़ें →' },
    bn: { note: 'এই পৃষ্ঠাটি ইংরেজিতে আরও নতুন।', link: 'বর্তমান ইংরেজি সংস্করণ পড়ুন →' },
    fr: { note: 'Cette page est plus récente en anglais.', link: 'Lire la version anglaise actuelle →' },
    ar: { note: 'هذه الصفحة أحدث باللغة الإنجليزية.', link: 'اقرأ النسخة الإنجليزية الحالية ←' },
    id: { note: 'Halaman ini lebih baru dalam bahasa Inggris.', link: 'Baca versi bahasa Inggris saat ini →' },
    ru: { note: 'Эта страница новее на английском языке.', link: 'Читать актуальную версию на английском →' },
    'zh-Hans': { note: '此页面的英文版本较新。', link: '阅读当前英文版本 →' },
    'zh-Hant': { note: '此頁面的英文版本較新。', link: '閱讀當前英文版本 →' },
    it: { note: 'Questa pagina è più recente in inglese.', link: 'Leggi la versione inglese attuale →' },
    de: { note: 'Diese Seite ist auf Englisch neuer.', link: 'Aktuelle englische Version lesen →' },
    tr: { note: 'Bu sayfa İngilizce olarak daha günceldir.', link: 'Güncel İngilizce sürümü okuyun →' },
    sw: { note: 'Ukurasa huu ni mpya zaidi kwa Kiingereza.', link: 'Soma toleo la sasa la Kiingereza →' },
    ml: { note: 'ഈ പേജ് ഇംഗ്ലീഷിൽ പുതിയതാണ്.', link: 'നിലവിലെ ഇംഗ്ലീഷ് പതിപ്പ് വായിക്കുക →' },
    ta: { note: 'இந்தப் பக்கம் ஆங்கிலத்தில் புதியது.', link: 'தற்போதைய ஆங்கிலப் பதிப்பைப் படிக்கவும் →' },
    uk: { note: 'Ця сторінка новіша англійською мовою.', link: 'Читати актуальну версію англійською →' },
    ur: { note: 'یہ صفحہ انگریزی میں نیا ہے۔', link: 'موجودہ انگریزی ورژن پڑھیں ←' },
    fa: { note: 'این صفحه در زبان انگلیسی جدیدتر است.', link: 'نسخه فعلی انگلیسی را بخوانید ←' },
    vi: { note: 'Trang này bằng tiếng Anh mới hơn.', link: 'Đọc phiên bản tiếng Anh hiện tại →' },
    el: { note: 'Αυτή η σελίδα είναι νεότερη στα αγγλικά.', link: 'Διαβάστε την τρέχουσα αγγλική έκδοση →' },
    fil: { note: 'Mas bago ang pahinang ito sa Ingles.', link: 'Basahin ang kasalukuyang bersyon sa Ingles →' },
    ja: { note: 'このページは英語版の方が新しいです。', link: '現在の英語版を読む →' },
    ko: { note: '이 페이지는 영어로 된 최신 버전이 있습니다.', link: '현재 영어 버전 읽기 →' },
});

/**
 * The label every translated page carries (house rule: a machine translation says so; cold review d5, 7 Nov 2026).
 * English: "Machine translation. Read the English original →". These 24 lines are themselves MACHINE DRAFTS, not yet read by a
 * speaker of each language; a volunteer or a funded pass replaces them. Right-to-left languages (ar, fa, ur) end the link with ←,
 * as the stale-page words above do.
 */
export const MACHINE_WORDS = Object.freeze({
    en: { note: 'Machine translation.', link: 'Read the English original →' },
    es: { note: 'Traducción automática.', link: 'Leer el original en inglés →' },
    pt: { note: 'Tradução automática.', link: 'Ler o original em inglês →' },
    hi: { note: 'मशीनी अनुवाद।', link: 'अंग्रेज़ी मूल पढ़ें →' },
    bn: { note: 'যান্ত্রিক অনুবাদ।', link: 'ইংরেজি মূল পড়ুন →' },
    fr: { note: 'Traduction automatique.', link: "Lire l'original en anglais →" },
    ar: { note: 'ترجمة آلية.', link: 'اقرأ الأصل الإنجليزي ←' },
    id: { note: 'Terjemahan mesin.', link: 'Baca aslinya dalam bahasa Inggris →' },
    ru: { note: 'Машинный перевод.', link: 'Читать оригинал на английском →' },
    'zh-Hans': { note: '机器翻译。', link: '阅读英文原文 →' },
    'zh-Hant': { note: '機器翻譯。', link: '閱讀英文原文 →' },
    it: { note: 'Traduzione automatica.', link: "Leggi l'originale in inglese →" },
    de: { note: 'Maschinelle Übersetzung.', link: 'Englisches Original lesen →' },
    tr: { note: 'Makine çevirisi.', link: 'İngilizce aslını okuyun →' },
    sw: { note: 'Tafsiri ya mashine.', link: 'Soma asili la Kiingereza →' },
    ml: { note: 'മെഷീൻ വിവർത്തനം.', link: 'ഇംഗ്ലീഷ് മൂലം വായിക്കുക →' },
    ta: { note: 'இயந்திர மொழிபெயர்ப்பு.', link: 'ஆங்கில மூலத்தைப் படிக்கவும் →' },
    uk: { note: 'Машинний переклад.', link: 'Читати оригінал англійською →' },
    ur: { note: 'مشینی ترجمہ۔', link: 'انگریزی اصل پڑھیں ←' },
    fa: { note: 'ترجمهٔ ماشینی.', link: 'اصل انگلیسی را بخوانید ←' },
    vi: { note: 'Bản dịch máy.', link: 'Đọc bản gốc tiếng Anh →' },
    el: { note: 'Αυτόματη μετάφραση.', link: 'Διαβάστε το αγγλικό πρωτότυπο →' },
    fil: { note: 'Salin ng makina.', link: 'Basahin ang orihinal sa Ingles →' },
    ja: { note: '機械翻訳です。', link: '英語の原文を読む →' },
    ko: { note: '기계 번역입니다.', link: '영어 원문 읽기 →' },
});

/** Legal banner words per language: "This is a translation to help you read it. The English version, dated <date>, is the one that applies." */
export const LEGAL_BANNER_WORDS = Object.freeze({
    en: (date) => `This is a translation to help you read it. The English version, dated ${date}, is the one that applies.`,
    es: (date) => `Esta es una traducción para ayudarle a leerla. La versión en inglés, con fecha del ${date}, es la que se aplica.`,
    pt: (date) => `Esta é uma tradução para ajudá-lo a lê-la. A versão em inglês, datada de ${date}, é a que se aplica.`,
    hi: (date) => `यह पढ़ने में सहायता के लिए एक अनुवाद है। ${date} दिनांकित अंग्रेज़ी संस्करण ही लागू होगा।`,
    bn: (date) => `এটি পড়ার সুবিধার্থে একটি অনুবাদ। ${date} তারিখের ইংরেজি সংস্করণটিই কার্যকর হবে।`,
    fr: (date) => `Ceci est une traduction pour vous aider à la lire. La version anglaise, en date du ${date}, est celle qui s'applique.`,
    ar: (date) => `هذه ترجمة لمساعدتك على قراءتها. النسخة الإنجليزية المؤرخة في ${date} هي المعتمدة.`,
    id: (date) => `Ini adalah terjemahan untuk membantu Anda membacanya. Versi bahasa Inggris, tertanggal ${date}, adalah versi yang berlaku.`,
    ru: (date) => `Это перевод для вашего удобства. Действительной является версия на английском языке от ${date}.`,
    'zh-Hans': (date) => `此翻译仅供阅读参考。以日期为 ${date} 的英文版本为准。`,
    'zh-Hant': (date) => `此翻譯僅供閱讀參考。以日期為 ${date} 的英文版本為準。`,
    it: (date) => `Questa è una traduzione per facilitarne la lettura. La versione in inglese, datata ${date}, è quella applicabile.`,
    de: (date) => `Dies ist eine Übersetzung als Lesehilfe. Die englische Fassung vom ${date} ist maßgebend.`,
    tr: (date) => `Bu, okumanıza yardımcı olmak için yapılan bir çeviridir. ${date} tarihli İngilizce sürüm geçerli olan sürümdür.`,
    sw: (date) => `Huu ni tafsiri ya kukusaidia kusoma. Toleo la Kiingereza, la tarehe ${date}, ndilo linalotumika.`,
    ml: (date) => `ഇത് വായിക്കാൻ സഹായിക്കുന്നതിനുള്ള ഒരു വിവർത്തനമാണ്. ${date} തീയതിയിലുള്ള ഇംഗ്ലീഷ് പതിപ്പാണ് ബാധകം.`,
    ta: (date) => `இது உங்களுக்கு வாசிக்க உதவும் மொழிபெயர்ப்பு. ${date} தேதியிட்ட ஆங்கிலப் பதிப்பே செல்லுபடியாகும்.`,
    uk: (date) => `Це переклад для полегшення читання. Дійсною є версія англійською мовою від ${date}.`,
    ur: (date) => `یہ آپ کو پڑھنے میں مدد کے لیے ترجمہ ہے۔ ${date} کی انگریزی ورژن ہی لاگو ہوگی۔`,
    fa: (date) => `این ترجمه برای سهولت در خواندن است. نسخه انگلیسی، مورخ ${date}، نسخه معتبر می‌باشد.`,
    vi: (date) => `Bản dịch này nhằm giúp bạn đọc dễ dàng hơn. Bản tiếng Anh, ghi ngày ${date}, là bản áp dụng chính thức.`,
    el: (date) => `Αυτή είναι μια μετάφραση για να σας βοηθήσει στην ανάγνωση. Η αγγλική έκδοση, με ημερομηνία ${date}, είναι αυτή που ισχύει.`,
    fil: (date) => `Ito ay isang salin upang matulungan kang basahin ito. Ang bersyong Ingles, na may petsang ${date}, ang siyang may bisa.`,
    ja: (date) => `これは読解を支援するための翻訳です。適用されるのは ${date} 付の英語版です。`,
    ko: (date) => `이 문서는 이해를 돕기 위한 번역본입니다. 적용되는 공식 문서는 ${date}자 영문본입니다.`,
});

/**
 * The Android download on beanpool.org/android (front doors S5): the Google-signed universal APK of one release, which
 * the director publishes as a GitHub Release asset, tag android-v<version>. One file holds it,
 * apps/website-src/android-apk.json, and the build writes it into every page in every language, so a release bumps
 * that file and runs `pnpm website:build`, nothing else. The address and the file's name follow from the version:
 *   version      "1.2.83"                      the release's versionName
 *   versionCode  305                           its versionCode (the asset is BeanPool-<version>-<versionCode>.apk)
 *   bytes        165595593                     the asset's size (`gh release view android-v<version> --json assets`)
 *   sha256       "ef61…"                       the asset's digest, 64 lowercase hex (the same listing's `digest`)
 */
export const APK_RELEASE_FILE = path.join(REPO_ROOT, 'apps', 'website-src', 'android-apk.json');

/** The release in android-apk.json, checked, with the asset's address, file name and size in MB. Throws on a bad file. */
export function readApkRelease(file = APK_RELEASE_FILE) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const { version, versionCode, bytes, sha256 } = raw;
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${file}: version must look like 1.2.83, got ${JSON.stringify(version)}`);
    if (!Number.isInteger(versionCode) || versionCode < 1) throw new Error(`${file}: versionCode must be a whole number, got ${JSON.stringify(versionCode)}`);
    if (!Number.isInteger(bytes) || bytes < 1) throw new Error(`${file}: bytes must be the asset's size, got ${JSON.stringify(bytes)}`);
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`${file}: sha256 must be 64 lowercase hex digits, got ${JSON.stringify(sha256)}`);
    const name = `BeanPool-${version}-${versionCode}.apk`;
    return {
        version, versionCode, bytes, sha256, file: name,
        url: `https://github.com/beanpool-org/beanpool/releases/download/android-v${version}/${name}`,
        mb: String(Math.round(bytes / 1e6)),
    };
}

let apkRelease = null;
function currentApkRelease() {
    if (!apkRelease) apkRelease = readApkRelease();
    return apkRelease;
}

/**
 * Writes the release into the elements that carry it: `<a data-apk="url">` gets its href, and a `<span>` or `<code>`
 * with data-apk="version", "mb", "file" or "sha256" gets that value as its only text.
 */
export function applyApkRelease(html, release = currentApkRelease()) {
    return html
        .replace(/<a\b[^>]*\bdata-apk="url"[^>]*>/g, (tag) => tag.replace(/\bhref="[^"]*"/, `href="${release.url}"`))
        .replace(/(<(span|code)\b[^>]*\bdata-apk="(version|mb|file|sha256)"[^>]*>)[^<]*(<\/\2>)/g,
            (m, open, tag, key, close) => `${open}${release[key]}${close}`);
}

/** The same elements with no values, so a release, which changes them in every language at once, leaves no page stale. */
const NO_APK_RELEASE = Object.freeze({ url: '', version: '', mb: '', file: '', sha256: '' });

/**
 * Computes canonical content hash of English HTML (sha256, first 16 hex digits).
 * Ignores dynamic frame elements (hreflang alternate tags, link-preview <meta> tags, structured data, footer languages row,
 * comments, whitespace) and the Android download's per-release values.
 */
export function pageContentHash(html) {
    const canonical = applyApkRelease(html, NO_APK_RELEASE)
        .replace(/<link\b[^>]*\/?>/gi, '')
        .replace(SOCIAL_META_RE, '')
        .replace(JSON_LD_RE, '')
        .replace(/<script\b[^>]*\bsrc=[^>]*\s*(?:\/>|>[\s\S]*?<\/script>)/gi, '')
        .replace(/<div\s+class="footer-languages"[\s\S]*?<\/div>/gi, '')
        .replace(/<details\s+class="lang-menu[^"]*"[\s\S]*?<\/details>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\?v=[^"'\s>]+/gi, '')
        .replace(/\r\n/g, '\n')
        .replace(/\s+/g, ' ')
        .trim();
    return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

/** Extracts source-hash from translation source file content. */
export function extractSourceHash(content) {
    const match = content.match(/<!--\s*source-hash:\s*([0-9a-f]{16})\s*-->/i);
    return match ? match[1] : null;
}

/** Builds hreflang alternate tags for a given page. Uses final extensionless absolute URLs. */
export function buildHreflangTags(page) {
    const isLegal = LEGAL_PAGES.includes(page);
    const isIndex = page === 'index.html';
    const slug = page.replace(/\.html$/, '');

    if (isLegal) {
        return [
            `    <link rel="alternate" hreflang="en" href="https://beanpool.org/${slug}">`,
            `    <link rel="alternate" hreflang="x-default" href="https://beanpool.org/${slug}">`
        ].join('\n');
    }

    const lines = [];
    for (const lang of LANGS) {
        let href;
        if (isIndex) {
            href = lang === 'en' ? 'https://beanpool.org/' : `https://beanpool.org/${lang}/`;
        } else {
            href = lang === 'en' ? `https://beanpool.org/${slug}` : `https://beanpool.org/${lang}/${slug}`;
        }
        lines.push(`    <link rel="alternate" hreflang="${lang}" href="${href}">`);
    }

    const defaultHref = isIndex ? 'https://beanpool.org/' : `https://beanpool.org/${slug}`;
    lines.push(`    <link rel="alternate" hreflang="x-default" href="${defaultHref}">`);

    return lines.join('\n');
}

/** The page's own address on beanpool.org in one language: extensionless, like the hreflang tags. */
export function pageUrl(page, lang) {
    const slug = page === 'index.html' ? '' : page.replace(/\.html$/, '');
    return lang === 'en' ? `https://beanpool.org/${slug}` : `https://beanpool.org/${lang}/${slug}`;
}

/**
 * The canonical tag: tells search engines this address is the page, not the copy at beanpool-org.pages.dev or a ?query variant.
 * The 404 page has none: it is served at every unknown address.
 */
export function buildCanonicalTag(page, lang) {
    if (page === '404.html') return '';
    return `    <link rel="canonical" href="${pageUrl(page, lang)}">`;
}

/** The link-preview image every page shares (scripts/website-og-image.mjs draws it). */
export const OG_IMAGE_URL = 'https://beanpool.org/og-image.jpg';
export const OG_IMAGE_ALT = 'The BeanPool bean logo beside the words BeanPool and Exchange for Communities, Not Commercial Banks';

/** Facebook's own locale codes (ll_CC): og:locale takes these, not the BCP 47 tags the pages use. */
export const OG_LOCALES = Object.freeze({
    en: 'en_AU', es: 'es_ES', pt: 'pt_BR', hi: 'hi_IN', bn: 'bn_BD', fr: 'fr_FR', ar: 'ar_AR', id: 'id_ID', ru: 'ru_RU',
    'zh-Hans': 'zh_CN', 'zh-Hant': 'zh_TW', it: 'it_IT', de: 'de_DE', tr: 'tr_TR', sw: 'sw_KE', ml: 'ml_IN', ta: 'ta_IN',
    uk: 'uk_UA', ur: 'ur_PK', fa: 'fa_IR', vi: 'vi_VN', el: 'el_GR', fil: 'fil_PH', ja: 'ja_JP', ko: 'ko_KR'
});

/** The Open Graph and Twitter card <meta> tags, one per line with the head's indent; the builder owns them. */
const SOCIAL_META_RE = /[ \t]*<meta\s+(?:property="og:|name="twitter:)[^>]*>[ \t]*\n?/gi;
/** The structured-data script the builder writes (the only ld+json on the pages). */
const JSON_LD_RE = /[ \t]*<script\s+type="application\/ld\+json">[\s\S]*?<\/script>[ \t]*\n?/gi;

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

/** Text as written in the HTML source to the characters it stands for. */
function decodeEntities(s) {
    return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec, hex, name) => {
        if (dec) return String.fromCodePoint(Number(dec));
        if (hex) return String.fromCodePoint(parseInt(hex, 16));
        return name.toLowerCase() in NAMED_ENTITIES ? NAMED_ENTITIES[name.toLowerCase()] : m;
    });
}

const escapeAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The page's own <title> and meta description as plain text (entities decoded); null for one the page does not have. */
export function readPageSummary(html) {
    const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1];
    const description = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1];
    return {
        title: title === undefined ? null : decodeEntities(title.trim()),
        description: description === undefined ? null : decodeEntities(description.trim())
    };
}

/**
 * Open Graph + Twitter card tags: a shared link shows the page's own title and description with the share image, in the page's
 * language. The 404 page has none: it is served at every unknown address.
 */
export function buildSocialTags(html, page, lang) {
    if (page === '404.html') return '';
    const { title, description } = readPageSummary(html);
    const tag = (key, value, attr = 'property') => `    <meta ${attr}="${key}" content="${escapeAttr(value)}">`;
    return [
        tag('og:type', 'website'),
        tag('og:site_name', 'BeanPool'),
        ...(title ? [tag('og:title', title)] : []),
        ...(description ? [tag('og:description', description)] : []),
        tag('og:url', pageUrl(page, lang)),
        tag('og:image', OG_IMAGE_URL),
        tag('og:image:width', '1200'),
        tag('og:image:height', '630'),
        tag('og:image:alt', OG_IMAGE_ALT),
        tag('og:locale', OG_LOCALES[lang]),
        tag('twitter:card', 'summary_large_image', 'name')
    ].join('\n');
}

const PLAY_STORE_URL = /https:\/\/play\.google\.com\/store\/apps\/details\?id=[A-Za-z0-9._]+/;
const APP_STORE_URL = /https:\/\/apps\.apple\.com\/[a-z]{2}\/app\/[a-z0-9-]+\/id\d+/;

/**
 * Structured data for the home page: who runs BeanPool, the site, and the app. Only what the page already says; the two store
 * addresses are read from the page's own badges (the Play one without the page's &hl= language), so they cannot drift.
 * applicationCategory is LifestyleApplication: BeanPool is a community's way of trading help and goods, and FinanceApplication would
 * present it as banking, which the site says it is not.
 */
export function buildJsonLd(html, lang) {
    const play = html.match(PLAY_STORE_URL);
    const apple = html.match(APP_STORE_URL);
    if (!play || !apple) throw new Error('index.html: the Google Play and App Store links are needed for the structured data');
    const url = pageUrl('index.html', lang);
    const graph = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'Organization',
                '@id': 'https://beanpool.org/#organization',
                name: 'The BeanPool Project',
                url: 'https://beanpool.org/',
                logo: 'https://beanpool.org/bean.png',
                sameAs: ['https://github.com/beanpool-org/beanpool']
            },
            {
                '@type': 'WebSite',
                '@id': `${url}#website`,
                name: 'BeanPool',
                url,
                inLanguage: lang,
                publisher: { '@id': 'https://beanpool.org/#organization' }
            },
            {
                '@type': 'SoftwareApplication',
                '@id': 'https://beanpool.org/#app',
                name: 'BeanPool',
                url: 'https://beanpool.org/',
                applicationCategory: 'LifestyleApplication',
                operatingSystem: 'Android, iOS, Web',
                offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
                installUrl: [play[0], apple[0]],
                publisher: { '@id': 'https://beanpool.org/#organization' }
            }
        ]
    };
    const json = JSON.stringify(graph, null, 2).replace(/</g, '\\u003c').split('\n').map((l) => `    ${l}`).join('\n');
    return `    <script type="application/ld+json">\n${json}\n    </script>`;
}

function injectHeadLinks(out, page, lang) {
    out = out.replace(/\s*<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/gi, '');
    out = out.replace(/(\s*<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>)+/gi, '');
    out = out.replace(SOCIAL_META_RE, '').replace(JSON_LD_RE, '');
    const blocks = [buildCanonicalTag(page, lang), buildHreflangTags(page), buildSocialTags(out, page, lang)];
    if (page === 'index.html') blocks.push(buildJsonLd(out, lang));
    return out.replace(/<\/head>/i, `${blocks.filter(Boolean).join('\n')}\n</head>`);
}

export const SITEMAP_FILE = path.join(WEBSITE_DIR, 'sitemap.xml');

/**
 * sitemap.xml: every page in every language it is published in, each with its language alternates, so search engines find
 * all 25 languages. A page that says noindex (404, global, status) is left out: the sitemap only offers pages that may be
 * listed. Built from the same page lists as the hreflang tags; --check keeps it in step.
 */
export function buildSitemap(websiteDir = WEBSITE_DIR) {
    const published = (page, lang) => {
        const file = lang === 'en' ? path.join(websiteDir, page) : path.join(websiteDir, lang, page);
        return fs.existsSync(file) && !/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(fs.readFileSync(file, 'utf8'));
    };
    const lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'
    ];
    for (const page of ALL_PAGES) {
        const langs = LANGS.filter((lang) => published(page, lang));
        for (const lang of langs) {
            lines.push('  <url>', `    <loc>${pageUrl(page, lang)}</loc>`);
            if (langs.length > 1) {
                for (const alt of langs) {
                    lines.push(`    <xhtml:link rel="alternate" hreflang="${alt}" href="${pageUrl(page, alt)}"/>`);
                }
                if (langs.includes('en')) lines.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${pageUrl(page, 'en')}"/>`);
            }
            lines.push('  </url>');
        }
    }
    lines.push('</urlset>', '');
    return lines.join('\n');
}

export const OG_IMAGE_FILE = path.join(WEBSITE_DIR, 'og-image.jpg');

/** A JPEG's width and height, from its first start-of-frame marker; null if it is not a JPEG. */
function jpegSize(buf) {
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
            return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
    }
    return null;
}

/**
 * What `--check` says about the share image every page's og:image points at: present, a 1200 x 630 JPEG (the doodle and the
 * rainbow band as a palette PNG), light enough for a chat preview.
 */
export function checkOgImage(file = OG_IMAGE_FILE) {
    const name = `apps/website/${path.basename(file)}`;
    if (!fs.existsSync(file)) return [`${name} is missing; run 'node scripts/website-og-image.mjs'`];
    const buf = fs.readFileSync(file);
    const size = jpegSize(buf);
    if (!size) return [`${name} is not a JPEG`];
    const errors = [];
    if (size.width !== 1200 || size.height !== 630) errors.push(`${name} is ${size.width}x${size.height}; the og:image tags say 1200x630`);
    if (buf.length > 200 * 1024) errors.push(`${name} is ${Math.round(buf.length / 1024)} KB; keep it under 200 KB`);
    return errors;
}

/**
 * Returns the 25 language links with correct href, hreflang, name and isCurrent flag.
 * One source of truth for both the footer language row and the top menu language selector.
 */
export function getLanguageLinks(page, currentLang) {
    const isLegal = LEGAL_PAGES.includes(page);
    return LANGS.map((lang) => {
        const isCurrent = lang === currentLang;
        let href;
        if (page === '404.html') {
            // Served at any depth: always from the site's root (rootAddresses)
            href = lang === 'en' ? `/${page}` : `/${lang}/${page}`;
        } else if (currentLang === 'en') {
            if (isLegal && lang !== 'en') {
                // On a legal page, each language link goes to that language's HOME page (/es/)
                href = `/${lang}/`;
            } else {
                href = lang === 'en' ? page : `${lang}/${page}`;
            }
        } else {
            if (isLegal && lang !== 'en') {
                href = `/${lang}/`;
            } else if (lang === 'en') {
                href = `../${page}`;
            } else if (lang === currentLang) {
                href = page;
            } else {
                href = `../${lang}/${page}`;
            }
        }
        return {
            lang,
            name: LANGUAGE_NAMES[lang],
            href,
            isCurrent
        };
    });
}

/** Builds the footer language row with all 25 languages in their own names. */
export function buildFooterLanguagesRow(page, currentLang) {
    const links = getLanguageLinks(page, currentLang).map(({ lang, name, href, isCurrent }) => {
        const currentAttr = isCurrent ? ' aria-current="page"' : '';
        return `                    <a href="${href}" hreflang="${lang}" lang="${lang}"${currentAttr}>${name}</a>`;
    });

    return [
        '            <div class="footer-languages">',
        ...links,
        '            </div>'
    ].join('\n');
}

/** Builds top menu language dropdown (desktop or phone) with all 25 languages. */
export function buildTopNavLanguageMenu(page, currentLang, isPhone = false) {
    const label = CHOOSE_LANGUAGE_WORDS[currentLang] || CHOOSE_LANGUAGE_WORDS.en;
    const links = getLanguageLinks(page, currentLang).map(({ lang, name, href, isCurrent }) => {
        const currentAttr = isCurrent ? ' aria-current="page"' : '';
        return `                        <a href="${href}" hreflang="${lang}" lang="${lang}"${currentAttr}>${name}</a>`;
    });

    if (isPhone) {
        return [
            '                    <details class="lang-menu phone-lang-menu">',
            `                        <summary class="lang-btn" aria-label="${label}" title="${label}"><span aria-hidden="true">🌐</span> <span>${label}</span></summary>`,
            '                        <div class="lang-dropdown">',
            ...links,
            '                        </div>',
            '                    </details>'
        ].join('\n');
    }

    return [
        '                <details class="lang-menu desktop-lang-menu">',
        `                    <summary class="lang-btn" aria-label="${label}" title="${label}"><span aria-hidden="true">🌐</span></summary>`,
        '                    <div class="lang-dropdown">',
        ...links,
        '                    </div>',
        '                </details>'
    ].join('\n');
}

/**
 * Injects desktop and phone top menu language selectors into navbar HTML.
 */
export function injectTopNavLanguageMenus(html, page, currentLang) {
    let out = html;
    out = out.replace(/\s*<details\s+class="lang-menu\s+desktop-lang-menu"[\s\S]*?<\/details>/gi, '');
    out = out.replace(/\s*<details\s+class="lang-menu\s+phone-lang-menu"[\s\S]*?<\/details>/gi, '');

    const desktopMenu = buildTopNavLanguageMenu(page, currentLang, false);
    const phoneMenu = buildTopNavLanguageMenu(page, currentLang, true);

    if (out.includes('class="nav-links"')) {
        if (/(\s*<a\b[^>]*class="[^"]*nav-cta[^"]*")/i.test(out)) {
            out = out.replace(/(\s*<a\b[^>]*class="[^"]*nav-cta[^"]*")/i, `\n${desktopMenu}$1`);
        } else {
            out = out.replace(/(<\/div>\s*(?:<!--[^\n]*-->\s*)?<details\b[^>]*class="[^"]*nav-menu)/i, `\n${desktopMenu}\n            $1`);
        }
    }

    if (out.includes('class="nav-menu-panel"')) {
        if (/<a\b[^>]*class="[^"]*nav-menu-cta[^"]*"[^>]*>[\s\S]*?<\/a>/i.test(out)) {
            out = out.replace(/(<a\b[^>]*class="[^"]*nav-menu-cta[^"]*"[^>]*>[\s\S]*?<\/a>)/i, `$1\n${phoneMenu}`);
        } else {
            out = out.replace(/(<div\b[^>]*class="[^"]*nav-menu-panel[^"]*"[^>]*>)/i, `$1\n${phoneMenu}`);
        }
    }

    return out;
}

/** Extracts the "Last Updated: <date>" string from a legal page. */
export function extractLegalDate(html) {
    const match = html.match(/Last Updated:\s*([^<]+)<\/strong>/i) ||
                  html.match(/Last Updated:\s*([A-Za-z0-9, ]+)/i);
    return match ? match[1].trim() : 'October 15, 2026';
}

export const PAGES_WITH_MAIN_JS = Object.freeze([
    'index.html',
    'getting-started.html',
    'android.html',
    'start.html',
    'help.html',
    'post-extraction.html',
    'rules.html',
    'safety.html',
    'privacy.html',
    'terms.html',
    'data-deletion.html'
]);

/**
 * Every link and file of the 404 page as an address from the site's root ("/de/rules.html", never "rules.html").
 * Cloudflare serves that page at any unknown address, however deep, and a relative link there means another unknown
 * address: crawlers followed them without end (/reply/tr/hi/fa/ar/..., about 30,000 requests a day in December 2026).
 * <base href="/"> is not enough: Meta's crawler doesn't read it. `dir` is the page's own folder: "/" or "/de/".
 */
export function rootAddresses(html, dir) {
    const from = (value) => {
        if (value === '' || /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(value)) return value;
        const url = new URL(value, `https://beanpool.org${dir}`);
        return `${url.pathname}${url.search}${url.hash}`;
    };
    return html
        .replace(/(\s(?:href|src)=")([^"]*)"/g, (all, attr, value) => `${attr}${from(value)}"`)
        .replace(/(\ssrcset=")([^"]*)"/g, (all, attr, list) => `${attr}${list.split(',').map((c) => c.trim().replace(/^\S+/, from)).join(', ')}"`);
}

/**
 * Injects hreflang tags and the footer language row into an English page.
 * Also ensures script loading and lang="en" on <html>.
 */
export function formatEnglishPage(page, html) {
    let out = html.replace(/\r\n/g, '\n');

    // 1. Ensure <html lang="en">
    out = out.replace(/<html(?:\s+lang="[^"]*")?/i, '<html lang="en"');

    // 2. Insert or replace the canonical and hreflang tags inside <head>
    out = injectHeadLinks(out, page, 'en');

    // 3. Insert or replace footer languages row inside <footer>
    if (out.includes('<footer>')) {
        out = out.replace(/\s*<div\s+class="footer-languages"[\s\S]*?<\/div>/gi, '');
        const footerRow = buildFooterLanguagesRow(page, 'en');
        out = out.replace(/<\/div>\s*<div class="footer-bottom">/i, `</div>\n${footerRow}\n            <div class="footer-bottom">`);
    }

    // 4. Insert or replace top navigation language buttons
    out = injectTopNavLanguageMenus(out, page, 'en');

    // 5. Ensure main.js is loaded on pages with navigation (NOT global.html or status.html which have single-script / strict CSP invariants)
    if (PAGES_WITH_MAIN_JS.includes(page) && !out.includes('main.js')) {
        out = out.replace(/<\/body>/i, '    <script src="main.js"></script>\n</body>');
    }

    // 6. The Android download's version, address, size, file name and digest, from android-apk.json
    out = applyApkRelease(out);

    // 7. The 404 page is served at any depth: no relative address in it
    if (page === '404.html') out = rootAddresses(out, '/');

    return out;
}

/** Injects a banner into the page's primary content container so it is not obscured by the fixed navbar. */
export function injectBanner(out, banner) {
    if (out.includes('<main')) {
        return out.replace(/(<main\b[^>]*>)/i, `$1\n${banner}`);
    } else if (out.includes('class="legal-content')) {
        return out.replace(/(<section\b[^>]*class="[^"]*legal-content[^"]*"[^>]*>)/i, `$1\n${banner}`);
    } else if (out.includes('hero-container')) {
        return out.replace(/(<div\b[^>]*class="[^"]*hero-container[^"]*"[^>]*>)/i, `$1\n${banner}`);
    } else if (out.includes('</nav>')) {
        return out.replace(/(<\/nav>)/i, `$1\n${banner}`);
    } else {
        return out.replace(/(<body\b[^>]*>)/i, `$1\n${banner}`);
    }
}

/**
 * Builds a translated page HTML from its content/ source, comparing against English.
 */
export function renderTranslatedPage(lang, page, sourceContent, englishHtml) {
    let out = sourceContent.replace(/\r\n/g, '\n');

    // 1. Remove the source-hash comment from the top of the body
    const sourceHash = extractSourceHash(out);
    out = out.replace(/<!--\s*source-hash:\s*[0-9a-f]{16}\s*-->\s*/i, '');

    const isRtl = RTL_LANGS.includes(lang);
    const isLegal = LEGAL_PAGES.includes(page);
    const enContentHash = pageContentHash(englishHtml);
    const isBehind = sourceHash && sourceHash !== enContentHash;

    // 2. Set <html lang="..."> and dir="rtl" for RTL languages
    out = out.replace(/<html(?:\s+[^>]*)?>/i, isRtl ? `<html lang="${lang}" dir="rtl">` : `<html lang="${lang}">`);
    if (isRtl) {
        out = out.replace(/<body(?:\s+[^>]*)?>/i, (m) => m.includes('dir=') ? m : m.replace('<body', '<body dir="rtl"'));
    } else {
        out = out.replace(/<body\s+dir="rtl"/i, '<body');
    }

    // 3. Rewrite relative asset paths
    // style.css, favicon.png, bean.png, fonts/, main.js, assets/
    out = out.replace(/\bhref="style\.css(\?v=[^"]*)?"/g, 'href="../style.css$1"');
    out = out.replace(/\bhref="favicon\.png"/g, 'href="../favicon.png"');
    out = out.replace(/\bsrc="bean\.png"/g, 'src="../bean.png"');
    out = out.replace(/\bhref="fonts\//g, 'href="../fonts/');
    out = out.replace(/\bsrc="main\.js(\?v=[^"]*)?"/g, 'src="../main.js$1"');
    out = out.replace(/\bsrc="assets\//g, 'src="../assets/');
    // srcset="assets/a.webp 1x, assets/b.webp 2x" (on <img> and on <picture>'s <source>): every candidate in the list moves, not only the first
    out = out.replace(/\bsrcset="([^"]*)"/g, (match, list) => `srcset="${list.replace(/(^\s*|,\s*)assets\//g, '$1../assets/')}"`);
    out = out.replace(/\bhref="(?:(?:\.\.\/)+)?guide\/([^"#?]+)(#[^"]*)?"/g, (match, slug, anchor) => {
        const langGuideFile = path.join(WEBSITE_DIR, 'guide', lang, slug);
        const hashPart = anchor || '';
        if (fs.existsSync(langGuideFile)) {
            return `href="../guide/${lang}/${slug}${hashPart}"`;
        }
        return `href="../guide/${slug}${hashPart}"`;
    });

    // 4. Rewrite internal page links:
    // For translated pages, links like href="getting-started.html" stay href="getting-started.html".
    // For legal pages (which are untranslated), links like href="privacy.html" become href="../privacy.html".
    for (const legalPage of LEGAL_PAGES) {
        const re = new RegExp(`\\bhref="${legalPage}(#[^"]*)?"`, 'g');
        out = out.replace(re, `href="../${legalPage}$1"`);
    }

    // Rewrite any links that point to the English root for pages that are translated
    // e.g. href="../rules.html" inside a translated page should be href="rules.html"
    // Also rewrite root-relative links: Door 1 is href="global" in every copy
    for (const trPage of TRANSLATED_PAGES) {
        const re = new RegExp(`\\bhref="\\.\\./${trPage}(#[^"]*)?"`, 'g');
        out = out.replace(re, `href="${trPage}$1"`);
        const base = trPage.replace(/\.html$/, '');
        const rootRe = new RegExp(`\\bhref="/(?:${trPage}|${base})(#[^"]*)?"`, 'g');
        const replacement = base === 'global' ? 'global' : trPage;
        out = out.replace(rootRe, `href="${replacement}$1"`);
    }

    // (b) on the 24 copies, the browser link is https://global.beanpool.org/?lang=<lang> and the Play link carries &hl=<lang>
    out = out.replace(/\bhref="https:\/\/global\.beanpool\.org(\/)?(?:\?lang=[^"&]*)?"/g, `href="https://global.beanpool.org/?lang=${lang}"`);
    out = out.replace(/\bhref="https:\/\/play\.google\.com\/store\/apps\/details\?([^"]*)"/g, (match, query) => {
        let cleanQuery = query.replace(/&(?:amp;)?hl=[a-zA-Z-]+/g, '');
        return `href="https://play.google.com/store/apps/details?${cleanQuery}&amp;hl=${lang}"`;
    });

    // 5. Insert the canonical and hreflang tags
    out = injectHeadLinks(out, page, lang);

    // 6. Insert footer language row
    if (out.includes('<footer>')) {
        out = out.replace(/\s*<div\s+class="footer-languages"[\s\S]*?<\/div>/gi, '');
        const footerRow = buildFooterLanguagesRow(page, lang);
        out = out.replace(/<\/div>\s*<div class="footer-bottom">/i, `</div>\n${footerRow}\n            <div class="footer-bottom">`);
    }

    // 6b. Insert top navigation language buttons
    out = injectTopNavLanguageMenus(out, page, lang);

    // 7. Inject banner if stale ("newer in English") or if legal page
    out = out.replace(/\s*<div\s+class="website-stale-banner"[\s\S]*?<\/div>/gi, '');
    out = out.replace(/\s*<div\s+class="website-legal-banner"[\s\S]*?<\/div>/gi, '');
    out = out.replace(/\s*<div\s+class="website-machine-banner"[\s\S]*?<\/div>/gi, '');

    const enHref = `../${page}`;

    if (isBehind) {
        const words = STALE_WORDS[lang] || STALE_WORDS.en;
        const banner = `    <div class="website-stale-banner"><p>${words.note} <a href="${enHref}">${words.link}</a></p></div>`;
        out = injectBanner(out, banner);
    } else if (isLegal) {
        const date = extractLegalDate(englishHtml);
        const bannerFn = LEGAL_BANNER_WORDS[lang] || LEGAL_BANNER_WORDS.en;
        const bannerText = bannerFn(date);
        const banner = `    <div class="website-legal-banner"><p>${bannerText} <a href="${enHref}">English (${date})</a></p></div>`;
        out = injectBanner(out, banner);
    }

    // 7b. Every translated page says it is a machine translation and links to its English original. Injected last, so it
    // sits above the stale or legal banner.
    const machine = MACHINE_WORDS[lang] || MACHINE_WORDS.en;
    out = injectBanner(out, `    <div class="website-machine-banner"><p>${machine.note} <a href="${enHref}">${machine.link}</a></p></div>`);

    // 8. Ensure main.js is loaded on pages with navigation (except global.html and status.html)
    if (PAGES_WITH_MAIN_JS.includes(page) && !out.includes('main.js')) {
        out = out.replace(/<\/body>/i, '    <script src="../main.js"></script>\n</body>');
    }

    // 9. The Android download's version, address, size, file name and digest, from android-apk.json
    out = applyApkRelease(out);

    // 10. The 404 page is served at any depth: no relative address in it
    if (page === '404.html') out = rootAddresses(out, `/${lang}/`);

    return out;
}

/** Prepares / drafts a language source under content/<lang>/. */
export function draftLanguage(lang) {
    if (!GUIDE_LANGS.includes(lang)) {
        throw new Error(`unknown language "${lang}"; must be one of ${GUIDE_LANGS.join(', ')}`);
    }

    const langDir = path.join(CONTENT_DIR, lang);
    fs.mkdirSync(langDir, { recursive: true });

    for (const page of TRANSLATED_PAGES) {
        const enPath = path.join(WEBSITE_DIR, page);
        if (!fs.existsSync(enPath)) continue;
        const enHtml = fs.readFileSync(enPath, 'utf8');
        const hash = pageContentHash(enHtml);
        const destPath = path.join(langDir, page);

        if (fs.existsSync(destPath)) {
            // Never re-stamp an existing file's hash without writing new text (that hides staleness)
            continue;
        }

        // Fresh draft initialized from English
        const contentToWrite = `<!-- source-hash: ${hash} -->\n${enHtml}`;
        fs.writeFileSync(destPath, contentToWrite, 'utf8');
    }
}

// ── Sign-in return pages ─────────────────────────────────────────────────────────────────────────────────────────
//
// A provider (Google, Facebook, Instagram, TikTok) sends the member back to one FIXED address (https://beanpool.org/auth/<provider>,
// registered with the provider), so the page cannot be a per-language copy at a per-language address the way the 11 translated pages
// are. Instead each page carries a table of the languages that have a translation of its few sentences and picks one when it opens:
// the member's own choice (the web app's `beanpool-language`; beanpool.org's `beanpool_lang`), else the browser's, else English.
// The pages are generated, so the five stay the same page: apps/website-src/auth/bounce.html (the template and the picker), the
// English and its ids from packages/beanpool-core/src/auth-bounce-words.ts, the translations from core's catalogs
// (packages/beanpool-core/words/<lang>.json, keyed by the English: the same words the translation pass already fills in). A language
// with no translation of a sentence shows the English; a missing translation is never a failure.

const AUTH_TEMPLATE = path.join(REPO_ROOT, 'apps', 'website-src', 'auth', 'bounce.html');
const AUTH_WORDS_SOURCE = path.join(REPO_ROOT, 'packages', 'beanpool-core', 'src', 'auth-bounce-words.ts');
const CORE_WORDS_DIR = path.join(REPO_ROOT, 'packages', 'beanpool-core', 'words');

/** The five pages: beanpool.org's four, and the web app's own Facebook return (served by every node at /auth/facebook.html). */
export const AUTH_PAGES = Object.freeze([
    { provider: 'Google', id: 'google', message: 'signIn', out: 'apps/website/auth/google.html' },
    { provider: 'Facebook', id: 'facebook', message: 'authentication', out: 'apps/website/auth/facebook.html' },
    { provider: 'Instagram', id: 'instagram', message: 'authentication', out: 'apps/website/auth/instagram.html' },
    { provider: 'TikTok', id: 'tiktok', message: 'authentication', out: 'apps/website/auth/tiktok.html' },
    { provider: 'Facebook', id: 'facebook', message: 'authentication', out: 'apps/pwa/public/auth/facebook.html' },
]);

/** The ids and English of auth-bounce-words.ts (`id: word('…')` lines), read as text so this script needs no TypeScript. */
export function readAuthWords(file = AUTH_WORDS_SOURCE) {
    const words = {};
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        const m = /^\s*(\w+):\s*word\((["'])(.+)\2\),?\s*$/.exec(line);
        if (m) words[m[1]] = m[3];
    }
    if (Object.keys(words).length === 0) throw new Error(`no word('…') lines found in ${path.relative(REPO_ROOT, file)}`);
    return words;
}

/** Core's catalogs for the 24 languages that have files (a language with no file yet is simply untranslated). */
export function readCoreCatalogs(dir = CORE_WORDS_DIR) {
    const catalogs = {};
    for (const lang of GUIDE_LANGS) {
        const file = path.join(dir, `${lang}.json`);
        if (fs.existsSync(file)) catalogs[lang] = JSON.parse(fs.readFileSync(file, 'utf8'));
    }
    return catalogs;
}

/** { lang: { id: translated } } for the languages that have at least one of the sentences; a sentence with no translation is left out. */
export function authTables(words, catalogs) {
    const tables = {};
    for (const lang of GUIDE_LANGS) {
        const table = {};
        for (const [id, english] of Object.entries(words)) {
            const said = catalogs?.[lang]?.[english];
            if (typeof said === 'string' && said.trim()) table[id] = said;
        }
        if (Object.keys(table).length > 0) tables[lang] = table;
    }
    return tables;
}

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** JSON for a <script>: never a closing tag or comment opener, never a line separator that old engines refuse. */
const LINE_SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`, 'g');
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(LINE_SEPARATORS, (c) => `\\u${c.charCodeAt(0).toString(16)}`);

/** One return page, as the build writes it. `words` and `catalogs` are the English and the translations (tests pass their own). */
export function renderAuthPage(page, { words = readAuthWords(), catalogs = readCoreCatalogs() } = {}) {
    for (const id of ['title', 'heading', page.message, 'open']) {
        if (typeof words[id] !== 'string') throw new Error(`auth-bounce-words.ts has no "${id}" sentence`);
    }
    const english = (id) => escapeText(words[id].split('{provider}').join(page.provider));
    const fills = {
        TITLE: english('title'),
        HEADING: english('heading'),
        MESSAGE_ID: page.message,
        MESSAGE: english(page.message),
        OPEN: english('open'),
        WORDS: scriptJson(authTables(words, catalogs)),
        LANGS: scriptJson(LANGS),
        PROVIDER_JSON: scriptJson(page.provider),
        PROVIDER_ID: page.id,
    };
    // One pass over the template: what a placeholder is replaced with is never read for placeholders again (a translation
    // that contains "{{PROVIDER_ID}}" stays as written).
    return fs.readFileSync(AUTH_TEMPLATE, 'utf8').replace(/\r\n/g, '\n').replace(/\{\{([A-Z_]+)\}\}/g, (whole, name) => {
        if (!Object.hasOwn(fills, name)) throw new Error(`apps/website-src/auth/bounce.html has a placeholder this build does not know: ${whole}`);
        return fills[name];
    });
}

/** Writes the five pages (only the ones that changed). Returns the paths it wrote. */
export function buildAuthPages(options) {
    const wrote = [];
    for (const page of AUTH_PAGES) {
        const file = path.join(REPO_ROOT, page.out);
        const html = renderAuthPage(page, options);
        if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== html) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, html, 'utf8');
            wrote.push(page.out);
        }
    }
    return wrote;
}

/** What `--check` says about the five pages: each exists and is exactly what the build writes now. */
export function checkAuthPages(options) {
    const errors = [];
    for (const page of AUTH_PAGES) {
        const file = path.join(REPO_ROOT, page.out);
        if (!fs.existsSync(file)) {
            errors.push(`missing sign-in return page: ${page.out}; run 'node scripts/website-build.mjs'`);
        } else if (fs.readFileSync(file, 'utf8') !== renderAuthPage(page, options)) {
            errors.push(`${page.out} is out of sync with apps/website-src/auth/bounce.html, packages/beanpool-core/src/auth-bounce-words.ts and core's words; run 'node scripts/website-build.mjs'`);
        }
    }
    return errors;
}

/** Builds all website pages from English sources and content/ per-language files. */
export function buildAll() {
    // 1. Update English pages
    for (const page of ALL_PAGES) {
        const enPath = path.join(WEBSITE_DIR, page);
        if (!fs.existsSync(enPath)) continue;
        const raw = fs.readFileSync(enPath, 'utf8');
        const formatted = formatEnglishPage(page, raw);
        if (formatted !== raw) {
            fs.writeFileSync(enPath, formatted, 'utf8');
        }
    }

    // 2. Build per-language pages
    for (const lang of GUIDE_LANGS) {
        const contentLangDir = path.join(CONTENT_DIR, lang);
        if (!fs.existsSync(contentLangDir)) continue;

        const targetLangDir = path.join(WEBSITE_DIR, lang);
        fs.mkdirSync(targetLangDir, { recursive: true });

        for (const file of fs.readdirSync(contentLangDir)) {
            if (!file.endsWith('.html')) continue;
            const srcPath = path.join(contentLangDir, file);
            const enPath = path.join(WEBSITE_DIR, file);
            if (!fs.existsSync(enPath)) continue;

            const srcContent = fs.readFileSync(srcPath, 'utf8');
            const enHtml = fs.readFileSync(enPath, 'utf8');
            const rendered = renderTranslatedPage(lang, file, srcContent, enHtml);
            const targetPath = path.join(targetLangDir, file);
            fs.writeFileSync(targetPath, rendered, 'utf8');
        }
    }

    // 3. The sign-in return pages (beanpool.org's four and the web app's own)
    buildAuthPages();

    // 4. sitemap.xml, from the pages now on disk
    fs.writeFileSync(SITEMAP_FILE, buildSitemap(), 'utf8');
}

/**
 * CI check:
 * - Every generated page matches renderTranslatedPage output bit-for-bit.
 * - Every generated page has lang attribute on <html>.
 * - Every generated page has 26 hreflang tags.
 * - Every generated page has the footer languages row.
 * - RTL languages (ar, fa, ur) have dir="rtl" on <body>.
 * - No English-only link where a translated page exists.
 * - Legal pages have banner mechanism, no legal translations shipped.
 */
export function checkWebsite() {
    const errors = [];

    // Check English pages
    for (const page of ALL_PAGES) {
        const enPath = path.join(WEBSITE_DIR, page);
        if (!fs.existsSync(enPath)) {
            errors.push(`missing English page: apps/website/${page}`);
            continue;
        }
        const current = fs.readFileSync(enPath, 'utf8');
        const expected = formatEnglishPage(page, current);
        if (current !== expected) {
            errors.push(`apps/website/${page} is out of sync with formatting; run 'node scripts/website-build.mjs'`);
        }

        // Verify top menu language buttons on English pages
        if (!current.includes('desktop-lang-menu')) {
            errors.push(`apps/website/${page} missing desktop language button in top menu`);
        }
        if (current.includes('class="nav-menu"') && !current.includes('phone-lang-menu')) {
            errors.push(`apps/website/${page} missing phone language button in top menu`);
        }

        // website-global-direct: index.html and 404.html carry the global-direct inline script
        if (page === 'index.html' || page === '404.html') {
            if (!/var\s+isIOS\s*=\s*\/iphone\|ipad\|ipod\/i\.test\(ua\)/.test(current)) {
                errors.push(`apps/website/${page} missing global-direct inline script`);
            }
        }
    }

    // Verify translation sources are not inside published apps/website/
    if (fs.existsSync(path.join(WEBSITE_DIR, 'content'))) {
        errors.push('apps/website/content exists; translation sources must be in apps/website-src/content outside the published folder');
    }

    // Check translated pages
    for (const lang of GUIDE_LANGS) {
        const contentLangDir = path.join(CONTENT_DIR, lang);
        if (!fs.existsSync(contentLangDir)) {
            errors.push(`missing content source folder for language: apps/website-src/content/${lang}`);
            continue;
        }

        const targetLangDir = path.join(WEBSITE_DIR, lang);
        if (!fs.existsSync(targetLangDir)) {
            errors.push(`missing generated folder for language: apps/website/${lang}`);
            continue;
        }

        const isRtl = RTL_LANGS.includes(lang);

        for (const page of TRANSLATED_PAGES) {
            const srcPath = path.join(contentLangDir, page);
            if (!fs.existsSync(srcPath)) {
                errors.push(`missing source file: apps/website-src/content/${lang}/${page}`);
                continue;
            }

            const genPath = path.join(targetLangDir, page);
            if (!fs.existsSync(genPath)) {
                errors.push(`missing generated page: apps/website/${lang}/${page}`);
                continue;
            }

            const enPath = path.join(WEBSITE_DIR, page);
            const srcContent = fs.readFileSync(srcPath, 'utf8');
            const enHtml = fs.readFileSync(enPath, 'utf8');
            const expectedHtml = renderTranslatedPage(lang, page, srcContent, enHtml);
            const actualHtml = fs.readFileSync(genPath, 'utf8');

            if (actualHtml !== expectedHtml) {
                errors.push(`apps/website/${lang}/${page} is out of sync with content/; run 'node scripts/website-build.mjs'`);
            }

            // Every translated page carries the machine-translation label, linking to its English original
            const original = page === '404.html' ? '/404.html' : `../${page}`;
            if (!actualHtml.includes(`<div class="website-machine-banner"><p>${(MACHINE_WORDS[lang] || MACHINE_WORDS.en).note} <a href="${original}">`)) {
                errors.push(`apps/website/${lang}/${page} is missing the machine-translation label linking to ${original}`);
            }

            // Verify <html lang="...">
            const langMatch = actualHtml.match(/<html[^>]*\blang="([^"]*)"/i);
            if (!langMatch || langMatch[1] !== lang) {
                errors.push(`apps/website/${lang}/${page} expected <html lang="${lang}">, got ${langMatch ? langMatch[0] : 'none'}`);
            }

            // Verify 26 hreflang tags
            const hreflangTags = [...actualHtml.matchAll(/<link\s+rel="alternate"\s+hreflang="([^"]*)"\s+href="([^"]*)"/gi)];
            if (hreflangTags.length !== 26) {
                errors.push(`apps/website/${lang}/${page} expected 26 hreflang tags (25 languages + x-default), got ${hreflangTags.length}`);
            }

            // Verify footer languages row (if page has footer)
            if (actualHtml.includes('<footer>') && !actualHtml.includes('class="footer-languages"')) {
                errors.push(`apps/website/${lang}/${page} missing footer languages row`);
            }

            // Verify top menu language buttons
            if (!actualHtml.includes('desktop-lang-menu')) {
                errors.push(`apps/website/${lang}/${page} missing desktop language button in top menu`);
            }
            if (actualHtml.includes('class="nav-menu"') && !actualHtml.includes('phone-lang-menu')) {
                errors.push(`apps/website/${lang}/${page} missing phone language button in top menu`);
            }

            // Verify RTL direction
            if (isRtl) {
                const bodyRtl = actualHtml.match(/<body[^>]*\bdir="rtl"/i);
                if (!bodyRtl) {
                    errors.push(`apps/website/${lang}/${page} is RTL language (${lang}) but <body> lacks dir="rtl"`);
                }
            }

            // Verify no English-only link where a translated page exists
            for (const trPage of TRANSLATED_PAGES) {
                if (trPage === page) continue;
                // Looking for links like href="../trPage", href="/trPage", or href="/base" where trPage exists in this lang
                const base = trPage.replace(/\.html$/, '');
                if (new RegExp(`href=["'](?:\\.\\./|/)(?:${trPage}|${base})(#[^"']*)?["']`, 'i').test(actualHtml)) {
                    errors.push(`apps/website/${lang}/${page} has English-only link to ${trPage} which exists translated`);
                }
            }

            // S0 amendment (a): build check that no /<lang>/ page links /global
            if (/\bhref=["']\/global(?:\.html)?(?:#[^"']*)?["']/i.test(actualHtml)) {
                errors.push(`apps/website/${lang}/${page} links /global instead of relative global`);
            }

            // S0 amendment (b): verify that visible global.beanpool.org link carries ?lang=<lang>
            const cleanVisible = actualHtml.replace(/<!--[\s\S]*?-->/g, '');
            if (cleanVisible.includes('https://global.beanpool.org') && !cleanVisible.includes(`https://global.beanpool.org/?lang=${lang}`)) {
                errors.push(`apps/website/${lang}/${page} has global.beanpool.org link without ?lang=${lang}`);
            }

            // S0 amendment (d), flipped by S14 (29 Oct 2026, App Store 1.2.83): global.html carries the apple-itunes-app meta tag
            // and sets IOS_OPEN_DOOR_LIVE to true in its script (set the flag back to false only together with removing the tag)
            if (page === 'global.html') {
                if (!/<meta\s+name="apple-itunes-app"\s+content="app-id=6761870086, app-argument=https:\/\/beanpool\.org\/global"/i.test(actualHtml)) {
                    errors.push(`apps/website/${lang}/${page} missing apple-itunes-app meta tag while IOS_OPEN_DOOR_LIVE is true`);
                }
                if (!/\bvar\s+IOS_OPEN_DOOR_LIVE\s*=\s*true\b/.test(actualHtml)) {
                    errors.push(`apps/website/${lang}/${page} missing IOS_OPEN_DOOR_LIVE = true in script`);
                }
            }

            // website-global-direct: index.html and 404.html carry the global-direct inline script
            if (page === 'index.html' || page === '404.html') {
                if (!/var\s+isIOS\s*=\s*\/iphone\|ipad\|ipod\/i\.test\(ua\)/.test(actualHtml) || !actualHtml.includes('.door-browser')) {
                    errors.push(`apps/website/${lang}/${page} missing global-direct inline script`);
                }
            }

            // Verify translated pages link to the guide page in their language when guide/<lang>/<slug> exists
            const guideLinks = actualHtml.matchAll(/href=["'](?:\.\.\/)+guide\/([^"'\s#?]+)[^"']*["']/gi);
            for (const gMatch of guideLinks) {
                const slug = gMatch[1];
                if (!slug.startsWith(`${lang}/`) && fs.existsSync(path.join(WEBSITE_DIR, 'guide', lang, slug))) {
                    errors.push(`apps/website/${lang}/${page} links to English guide page "${slug}" although guide/${lang}/${slug} exists`);
                }
            }
        }

        // Verify NO legal pages exist under content/<lang> or apps/website/<lang>
        for (const legalPage of LEGAL_PAGES) {
            if (fs.existsSync(path.join(contentLangDir, legalPage))) {
                errors.push(`legal translation ${legalPage} must NOT be shipped in slice S6`);
            }
            if (fs.existsSync(path.join(targetLangDir, legalPage))) {
                errors.push(`generated legal translation apps/website/${lang}/${legalPage} must NOT exist in slice S6`);
            }
        }
    }

    errors.push(...checkAuthPages());
    errors.push(...checkOgImage());

    if (!fs.existsSync(SITEMAP_FILE) || fs.readFileSync(SITEMAP_FILE, 'utf8') !== buildSitemap()) {
        errors.push("apps/website/sitemap.xml is out of date; run 'node scripts/website-build.mjs'");
    }

    return errors;
}

/** Counts the number of translated content files that are behind (stale) relative to English source. */
export function countStalePages() {
    let stale = 0;
    for (const lang of GUIDE_LANGS) {
        const contentLangDir = path.join(CONTENT_DIR, lang);
        if (!fs.existsSync(contentLangDir)) continue;
        for (const page of TRANSLATED_PAGES) {
            const srcPath = path.join(contentLangDir, page);
            const enPath = path.join(WEBSITE_DIR, page);
            if (!fs.existsSync(srcPath) || !fs.existsSync(enPath)) continue;
            const srcContent = fs.readFileSync(srcPath, 'utf8');
            const enHtml = fs.readFileSync(enPath, 'utf8');
            const sourceHash = extractSourceHash(srcContent);
            const enHash = pageContentHash(enHtml);
            if (sourceHash && sourceHash !== enHash) {
                stale++;
            }
        }
    }
    return stale;
}

/**
 * Records the current English content hash on one translated page under apps/website-src/content/<lang>/<page>.
 * Refuses a page whose translation source file is missing.
 */
export function markCurrent(lang, page) {
    if (!GUIDE_LANGS.includes(lang)) {
        throw new Error(`unknown or invalid language: "${lang}"`);
    }

    const pageFile = page.endsWith('.html') ? page : `${page}.html`;
    if (!TRANSLATED_PAGES.includes(pageFile)) {
        throw new Error(`unknown or untranslated page: "${page}"`);
    }

    const enPath = path.join(WEBSITE_DIR, pageFile);
    if (!fs.existsSync(enPath)) {
        throw new Error(`English page missing: apps/website/${pageFile}`);
    }

    const destPath = path.join(CONTENT_DIR, lang, pageFile);
    if (!fs.existsSync(destPath)) {
        throw new Error(`Translation source file missing: apps/website-src/content/${lang}/${pageFile}`);
    }

    const enHtml = fs.readFileSync(enPath, 'utf8');
    const hash = pageContentHash(enHtml);
    const existing = fs.readFileSync(destPath, 'utf8');

    let updated;
    if (/<!--\s*source-hash:\s*[0-9a-f]{16}\s*-->/i.test(existing)) {
        updated = existing.replace(/<!--\s*source-hash:\s*[0-9a-f]{16}\s*-->/i, `<!-- source-hash: ${hash} -->`);
    } else {
        updated = `<!-- source-hash: ${hash} -->\n${existing}`;
    }

    fs.writeFileSync(destPath, updated, 'utf8');
    return hash;
}

/** One-time re-stamp of verbatim content files with the corrected text-only content hash. */
export function restampContentHashes() {
    for (const page of TRANSLATED_PAGES) {
        const enPath = path.join(WEBSITE_DIR, page);
        if (!fs.existsSync(enPath)) continue;
        const enHtml = fs.readFileSync(enPath, 'utf8');
        const hash = pageContentHash(enHtml);
        for (const lang of GUIDE_LANGS) {
            const destPath = path.join(CONTENT_DIR, lang, page);
            if (!fs.existsSync(destPath)) continue;
            const existing = fs.readFileSync(destPath, 'utf8');
            const updated = existing.replace(/<!--\s*source-hash:\s*[0-9a-f]{16}\s*-->/i, `<!-- source-hash: ${hash} -->`);
            fs.writeFileSync(destPath, updated, 'utf8');
        }
    }
}

// ── CLI Execution ─────────────────────────────────────────────────────────────
if (process.argv[1] === __filename) {
    const args = process.argv.slice(2);
    if (args.includes('--check')) {
        const errors = checkWebsite();
        if (errors.length > 0) {
            console.error('Website translation check failed:');
            for (const err of errors) console.error(`  ✗ ${err}`);
            process.exit(1);
        }
        const stale = countStalePages();
        console.log(`✓ Website translation check passed (${stale} stale).`);
        process.exit(0);
    } else if (args[0] === '--draft') {
        const lang = args[1];
        if (!lang) {
            console.error('Usage: node scripts/website-build.mjs --draft <lang>');
            process.exit(1);
        }
        draftLanguage(lang);
        console.log(`✓ Drafted content for ${lang}.`);
        process.exit(0);
    } else if (args[0] === '--mark-current') {
        const lang = args[1];
        const page = args[2];
        if (!lang) {
            for (const l of GUIDE_LANGS) {
                for (const p of TRANSLATED_PAGES) {
                    try { markCurrent(l, p); } catch (e) {}
                }
            }
            console.log('✓ Marked all translations current.');
            process.exit(0);
        } else if (!page) {
            for (const p of TRANSLATED_PAGES) {
                try { markCurrent(lang, p); } catch (e) {}
            }
            console.log(`✓ Marked all ${lang} translations current.`);
            process.exit(0);
        }
        try {
            const hash = markCurrent(lang, page);
            console.log(`✓ Marked ${lang}/${page} current (source-hash: ${hash}).`);
            process.exit(0);
        } catch (e) {
            console.error(`Error: ${e.message}`);
            process.exit(1);
        }
    } else {
        buildAll();
        console.log('✓ Built website pages in all languages.');
    }
}
