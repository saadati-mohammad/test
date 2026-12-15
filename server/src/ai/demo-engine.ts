/**
 * موتور «رایان‌ای‌آی دمو» — یک مدل نمایشی محلی که بدون کلید API کار می‌کند.
 * هدف: تجربه‌ی کامل رابط کاربری (استریم، مارک‌داون، کد، ریاضی، فارسی) بدون هزینه.
 */

import type { ChatTurn } from "./types.js";

function normalize(text: string): string {
  return text
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u200c\u200f\u200e]/g, " ")
    .replace(/[؟?!.,،؛:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function extractMath(expr: string): string | null {
  const e = expr
    .replace(/[×xX]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[^0-9+\-*/().^%\s]/g, "")
    .replace(/\^/g, "**")
    .trim();
  if (!/[0-9]/.test(e) || !/[+\-*/%]/.test(e)) return null;
  if (!/[-+*/().%\d\s*]+/.test(e)) return null;
  return e;
}

function safeEval(expression: string): number | null {
  try {
    // فقط عبارت‌های ریاضی ساده
    if (!/^[0-9+\-*/().%\s*]+$/.test(expression)) return null;
    const result = Function(`"use strict"; return (${expression});`)();
    if (typeof result !== "number" || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

function detectLanguage(text: string): "fa" | "en" {
  return /[\u0600-\u06FF]/.test(text) ? "fa" : "en";
}

const CODE_SNIPPETS: Record<string, { title: string; lang: string; code: string }> = {
  "پایتون": {
    title: "نمونه کد پایتون",
    lang: "python",
    code: `# محاسبه اعداد اول تا عدد n
def primes(n: int) -> list[int]:
    result = []
    for num in range(2, n + 1):
        if all(num % i != 0 for i in range(2, int(num ** 0.5) + 1)):
            result.append(num)
    return result

print(primes(30))
# [2, 3, 5, 7, 11, 13, 17, 19, 23, 29]`,
  },
  "java": {
    title: "نمونه کد Java",
    lang: "java",
    code: `public class Main {
    public static void main(String[] args) {
        for (int i = 1; i <= 5; i++) {
            System.out.println("سلام دنیا " + i);
        }
    }
}`,
  },
  "javascript": {
    title: "نمونه کد JavaScript",
    lang: "javascript",
    code: `// تابع fetch با مدیریت خطا
async function getData(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(\`خطای HTTP: \${res.status}\`);
  return res.json();
}

getData("https://api.example.com/items")
  .then((data) => console.log(data))
  .catch((err) => console.error(err));`,
  },
  "react": {
    title: "نمونه کامپوننت React",
    lang: "tsx",
    code: `import { useState } from "react";

export default function Counter() {
  const [count, setCount] = useState(0);

  return (
    <div className="p-4 text-center">
      <p className="mb-2 text-xl">شمارنده: {count}</p>
      <button
        onClick={() => setCount((c) => c + 1)}
        className="rounded-lg bg-orange-500 px-4 py-2 text-white"
      >
        افزایش
      </button>
    </div>
  );
}`,
  },
  "sql": {
    title: "نمونه کوئری SQL",
    lang: "sql",
    code: `-- ۵ کاربر برتر بر اساس تعداد سفارش
SELECT u.id, u.name, COUNT(o.id) AS orders_count
FROM users u
JOIN orders o ON o.user_id = u.id
GROUP BY u.id, u.name
ORDER BY orders_count DESC
LIMIT 5;`,
  },
  "html": {
    title: "نمونه صفحه HTML",
    lang: "html",
    code: `<!DOCTYPE html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <title>سلام دنیا</title>
  </head>
  <body>
    <h1>سلام دنیا 👋</h1>
    <script>
      console.log("صفحه بارگذاری شد");
    </script>
  </body>
</html>`,
  },
  "css": {
    title: "نمونه استایل CSS",
    lang: "css",
    code: `/* کارت شیشه‌ای مدرن */
.card {
  background: rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 16px;
  padding: 24px;
  transition: transform 0.2s ease;
}

.card:hover {
  transform: translateY(-4px);
}`,
  },
};

const POEMS = [
  `> «بنی‌آدم اعضای یکدیگرند / که در آفرینش ز یک گوهرند»
> — سعدی`,
  `> «هر که را جامه ز عشقی چاک شد / او ز حرص و عیب کلی پاک شد»
> — مولانا`,
  `> «الا یا ایها الساقی ادر کأساً و ناولها / که عشق آسان نمود اول ولی افتاد مشکل‌ها»
> — حافظ`,
];

const JOKES = [
  "به برنامه‌نویس گفتند: چرا کدت را کامنت نمی‌گذاری؟ گفت: خودم که یادم هست! 😄",
  "یک باگ وارد کافه شد و سفارش داد؛ صاحب کافه گفت: «ما اینجا باگ سرو نمی‌کنیم.» باگ گفت: «مشکلی نیست، من خودم پیدایتان می‌کنم!» 🐛",
  "می‌دانید چرا برنامه‌نویس‌ها همیشه اشتباه می‌کنند بین «هالووین» و «کریسمس»؟ چون Oct 31 == Dec 25! 🎃🎄",
];

function confidence(_intent: string): string {
  return `\n\n---\n*🧪 این پاسخ توسط **مدل نمایشی رایان‌ای‌آی** تولید شد. برای گفت‌وگوی واقعی با کلاد، در تنظیمات (⚙️) کلید API خود را وارد کنید.*`;
}

export function generateDemoReply(
  messages: ChatTurn[],
  _systemPrompt: string,
): { text: string } {
  const last = [...messages].reverse().find((m) => m.role === "user");
  const userText = last?.content?.trim() ?? "";
  const n = normalize(userText);
  const lang = detectLanguage(userText);
  const historyCount = messages.filter((m) => m.role === "user").length;

  // ۱) محاسبه ریاضی
  const mathExpr = extractMath(userText);
  if (mathExpr && /[0-9]+\s*[+\-*/×÷x%^]\s*[0-9]/.test(userText)) {
    const value = safeEval(mathExpr);
    if (value !== null) {
      const pretty = Number.isInteger(value)
        ? value.toLocaleString("en-US")
        : value.toLocaleString("en-US", { maximumFractionDigits: 6 });
      return {
        text: `حاصل محاسبه:\n\n\`\`\`text\n${mathExpr.replace(/\*\*/g, "^")} = ${pretty}\n\`\`\`\n\nاگر محاسبه‌ی دیگری خواستی فقط بنویس؛ مثلاً \`(120 * 0.2) + 45\`.`,
      };
    }
  }

  // ۲) سلام و احوال‌پرسی
  if (/^(سلام|درود|های|hello|hi|hey|slm)(\s|$|د|ت)/.test(n) && userText.length < 40) {
    const greeting =
      lang === "en"
        ? `Hello! 👋 I'm **RayanAI** — an assistant inspired by Claude. I can chat, write code, explain concepts, summarize, and do math.\n\nHow can I help you today?`
        : `سلام! 👋 خوش اومدی. من **رایان‌ای‌آی** هستم — می‌تونم مثل کلاد باهات گفت‌وگو کنم، کد بنویسم، توضیح بدم، خلاصه کنم و محاسبه انجام بدم.\n\nامروز چطور می‌تونم کمکت کنم؟`;
    return { text: greeting + confidence("greet") };
  }

  // ۳) هویت
  if (/(تو کی هستی|کی هستی|اسمت چیه|چه هوش مصنوعی|چه کاری میتونی|چیکار میتونی|قابلیت|خودت را معرفی|معرفی کن)/.test(n)) {
    return {
      text: `من **رایان‌ای‌آی** هستم؛ یک دستیار هوشمند فارسی‌زبان با الهام از سبک گفت‌وگوی **Claude**.

می‌تونم این کارها رو برات انجام بدم:

| توانایی | نمونه |
| --- | --- |
| 💬 گفت‌وگوی طبیعی | پاسخ به سؤالات عمومی و تخصصی |
| 💻 برنامه‌نویسی | نوشتن، توضیح و دیباگ کد در زبان‌های مختلف |
| 🧮 ریاضی | محاسبه‌ی عبارت‌ها مثل \`(12 * 7) + 5\` |
| ✍️ نویسندگی | مقاله، ایمیل، کپشن، ترجمه‌ی روان |
| 💡 ایده‌پردازی | طوفان فکری برای پروژه و کسب‌وکار |
| 📚 خلاصه‌سازی | خلاصه کردن متن‌های طولانی |

> **نکته:** الان در حالت «نسخه نمایشی» هستم. با وارد کردن کلید API در ⚙️ تنظیمات، به مدل واقعی Claude وصل می‌شوم.

حالا بگو از کجا شروع کنیم؟`,
    };
  }

  // ۴) کد
  const codeKey = Object.keys(CODE_SNIPPETS).find((k) => n.includes(normalize(k)));
  if (/(کد|برنامه|تابع|بنویس|بنویسید|کامپوننت|اسکریپت|code|function)/.test(n) || codeKey) {
    const snippet = codeKey ? CODE_SNIPPETS[codeKey] : undefined;
    if (snippet) {
      const s = snippet;
      return {
        text: `حتماً! این یک ${s.title} است که می‌تونی به‌عنوان شروع استفاده کنی:\n\n\`\`\`${s.lang}\n${s.code}\n\`\`\`\n\nدر این کد:\n- ساختار پایه و خوانا رعایت شده\n- می‌تونی ورودی و خروجی را مطابق نیازت تغییر بدی\n\nاگر بخوای، می‌تونم مرحله‌به‌مرحله توضیحش بدم یا نسخه‌ی کامل‌تری بنویسم.`,
      };
    }
    return {
      text: `برای اینکه کد دقیق‌تری بنویسم، این‌ها رو بگو:

1. **زبان برنامه‌نویسی** (مثلاً Python، JavaScript، React، SQL)
2. **ورودی و خروجی مورد انتظار**
3. **محدودیت‌ها یا کتابخانه‌های خاص** (اگر داری)

مثلاً بگو: «یه تابع پایتون برای محاسبه اعداد اول بنویس» یا «یه کامپوننت React برای شمارنده بده».`,
    };
  }

  // ۵) شعر
  if (/(شعر|غزل|شعر بگو|مولانا|حافظ|سعدی)/.test(n)) {
    return { text: `بفرما، یک بیت ناب:\n\n${POEMS[historyCount % POEMS.length]}\n\nاگر شعر خاصی یا موضوعی می‌خوای، بگو تا با اون حال‌وهوا برات بنویسم.` };
  }

  // ۶) جوک
  if (/(جوک|لطیفه|بخندون|خنده)/.test(n)) {
    return { text: JOKES[historyCount % JOKES.length] + "\n\nیکی دیگه هم بخوای دارم! 😄" };
  }

  // ۷) ایده‌پردازی
  if (/(ایده|طوفان فکری|brainstorm|پیشنهاد بده)/.test(n)) {
    return {
      text: `بذار چند ایده‌ی اولیه برات بپرونم و بعد با هم بهترینش رو انتخاب کنیم:

1. **مینیمال و سریع** — روی یک قابلیت کلیدی تمرکز کن و آن را بی‌نقص انجام بده.
2. **گیمیفای‌شده** — عناصر بازی و امتیاز را اضافه کن تا تعامل بیشتر شود.
3. **مبتنی بر داده** — از داده‌های واقعی استفاده کن تا خروجی‌ها شخصی‌سازی شوند.
4. **اجتماع‌محور** — بخش اشتراک‌گذاری و همکاری بین کاربران اضافه کن.
5. **آموزشی** — با آموزش گام‌به‌گام، ورود کاربران تازه را ساده کن.

می‌خوای روی کدوم ایده عمیق‌تر بشیم؟`,
    };
  }

  // ۸) خلاصه‌سازی
  if (/(خلاصه|summarize|چکیده)/.test(n) && userText.length > 120) {
    const sentences = userText.split(/[.!؟?\n]+/).map((s) => s.trim()).filter((s) => s.length > 15);
    const top = sentences.slice(0, 3).map((s, i) => `${i + 1}. ${s.slice(0, 110)}${s.length > 110 ? "…" : ""}`).join("\n");
    return {
      text: `**خلاصه‌ی متن شما:**\n\n${top || "متن برای خلاصه‌سازی خیلی کوتاه است."}\n\n> برای خلاصه‌سازی دقیق‌تر با دستیار واقعی، کلید API را در تنظیمات وارد کنید.`,
    };
  }

  // ۹) پاسخ انگلیسی
  if (lang === "en") {
    return {
      text: `I'm **RayanAI**, an assistant inspired by Claude's conversation style. 🌟

Right now I'm running in **demo mode**, so I can help with simple things like math (try \`(12 * 7) + 5\`), code templates, and brainstorming.

To unlock full conversational AI, open **Settings (⚙️)** and add your API key (Anthropic, OpenAI, Google, or OpenRouter).

What would you like to try?`,
    };
  }

  // ۱۰) پاسخ عمومی
  const topic = userText.split(/\s+/).slice(0, 6).join(" ");
  return {
    text: `درباره‌ی **«${topic}»** چه چیزی دوست داری بدونی؟ می‌تونم این‌طور کمکت کنم:

- 🔍 **توضیح ساده**: مفهوم را قدم‌به‌قدم توضیح بدم
- 🧩 **مثال عملی**: با یک نمونه‌ی واقعی نشان بدم
- ⚖️ **مقایسه**: گزینه‌ها و مزایا/معایب را کنار هم بگذارم
- 📝 **قدم‌های اجرایی**: یک نقشه‌ی کار عملی برایت بنویسم

> 💡 در حالت نمایشی هستم و گفت‌وگوی کامل نیاز به کلید API دارد؛ ولی ساختار رابط کاربری، استریم، مارک‌داون و کد درست کار می‌کند.

سؤال دقیق‌ترت را بپرس تا بهتر راهنمایی‌ت کنم!`,
  };
}

/** پاسخ را به تکه‌های کوچک تقسیم می‌کند تا حس استریم واقعی ایجاد شود */
export function* chunkText(text: string, size = 3): Generator<string> {
  const tokens = text.split(/(\s+)/);
  let buffer = "";
  let count = 0;
  for (const t of tokens) {
    buffer += t;
    count++;
    if (count >= size) {
      yield buffer;
      buffer = "";
      count = 0;
    }
  }
  if (buffer) yield buffer;
}
