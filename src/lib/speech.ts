import { normalizeWord } from "@/lib/text";
import type {
  GeneratedSpeech,
  LanguageCode,
  ReferenceWord,
  SpeechBlock,
} from "@/lib/types";

interface SpeechTopic {
  title: string;
  blocks: Array<{ language: LanguageCode; text: string }>;
}

const TOPICS: SpeechTopic[] = [
  {
    title: "Curiosity & Community",
    blocks: [
      {
        language: "en-US",
        text: "Every journey begins when we pause observe our surroundings and ask how small choices can improve the lives around us",
      },
      {
        language: "ar",
        text: "تبدأ كل رحلة مفيدة عندما نتوقف قليلا ونراقب ما حولنا ونسأل كيف تصنع اختياراتنا الصغيرة حياة أفضل للجميع في مجتمعنا",
      },
      {
        language: "en-US",
        text: "Curiosity gives ordinary moments new meaning because careful questions reveal patterns connections and opportunities that hurried minds often overlook completely",
      },
      {
        language: "ar",
        text: "يمنح الفضول اللحظات العادية معنى جديدا لأن الأسئلة الدقيقة تكشف أنماطا وروابط وفرصا قد تتجاوزها العقول المستعجلة دائما دون انتباه",
      },
      {
        language: "en-US",
        text: "Communities grow stronger when people listen with patience share knowledge and welcome different experiences without fear judgment or unnecessary division",
      },
      {
        language: "ar",
        text: "تقوى المجتمعات حين يصغي الناس بصبر ويتشاركون المعرفة ويرحبون بالتجارب المختلفة دون خوف أو أحكام أو انقسام لا ضرورة له",
      },
      {
        language: "en-US",
        text: "When challenges appear cooperation turns uncertainty into practical action allowing neighbors to protect resources solve problems and restore confidence together",
      },
      {
        language: "ar",
        text: "عندما تظهر التحديات يحول التعاون الثابت الغموض إلى عمل عملي ويساعد الجيران على حماية الموارد وحل المشكلات واستعادة الثقة معا",
      },
      {
        language: "en-US",
        text: "Progress lasts when reflection follows action and each lesson becomes a promise to build tomorrow with courage fairness and imagination",
      },
      {
        language: "ar",
        text: "يدوم التقدم عندما يتبع التأمل العمل ويصبح كل درس وعدا مشتركا لبناء الغد بشجاعة وعدل وخيال يخدمان الناس في مكان",
      },
    ],
  },
  {
    title: "The Resilient City",
    blocks: [
      {
        language: "en-US",
        text: "A resilient city begins with streets that welcome everyone clean air reliable transport and public spaces designed for daily connection",
      },
      {
        language: "ar",
        text: "تبدأ المدينة المرنة بشوارع ترحب بالجميع وهواء نظيف ونقل موثوق ومساحات عامة مصممة للتواصل الإنساني اليومي بين سكانها جميعا دائما",
      },
      {
        language: "en-US",
        text: "Good planning studies how families move work learn and rest then turns observations into services that remain useful during change",
      },
      {
        language: "ar",
        text: "يدرس التخطيط الجيد كيف تتحرك الأسر وتعمل وتتعلم وتستريح ثم يحول تلك الملاحظات إلى خدمات تبقى مفيدة أثناء التغيير المستمر",
      },
      {
        language: "en-US",
        text: "Trees shade busy paths gardens absorb rain and buildings save energy while giving residents healthier quieter places to live comfortably",
      },
      {
        language: "ar",
        text: "تظلل الأشجار الطرق المزدحمة وتمتص الحدائق المطر وتحفظ المباني الذكية الطاقة بينما تمنح السكان أماكن صحية وهادئة للعيش براحة يوميا",
      },
      {
        language: "en-US",
        text: "Prepared neighborhoods share clear information check vulnerable households and practice simple responses before storms heat waves or emergencies arrive nearby",
      },
      {
        language: "ar",
        text: "تتشارك الأحياء المستعدة معلومات واضحة وتطمئن على الأسر الضعيفة وتتدرب على استجابات بسيطة قبل العواصف وموجات الحر أو الطوارئ القريبة",
      },
      {
        language: "en-US",
        text: "Lasting resilience comes from trust because people protect systems more carefully when decisions are transparent fair and shaped together locally",
      },
      {
        language: "ar",
        text: "تأتي المرونة الدائمة من الثقة لأن الناس يحمون الأنظمة المشتركة بعناية أكبر عندما تكون القرارات شفافة وعادلة ويصوغونها معا محليا",
      },
    ],
  },
];

function tokenizeBlock(text: string): string[] {
  return text.trim().split(/\s+/);
}

function assertTopic(topic: SpeechTopic): void {
  if (topic.blocks.length !== 10) {
    throw new Error(`${topic.title} must contain exactly ten blocks.`);
  }

  topic.blocks.forEach((block, index) => {
    const expectedLanguage: LanguageCode = index % 2 === 0 ? "en-US" : "ar";
    if (block.language !== expectedLanguage) {
      throw new Error(`${topic.title} block ${index + 1} has the wrong language.`);
    }
    const count = tokenizeBlock(block.text).length;
    if (count !== 20) {
      throw new Error(
        `${topic.title} block ${index + 1} must contain 20 words; found ${count}.`,
      );
    }
  });
}

TOPICS.forEach(assertTopic);

export function randomSeed(): number {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    return crypto.getRandomValues(new Uint32Array(1))[0] ?? Date.now();
  }
  return Math.floor(Math.random() * 0xffffffff);
}

export function generateSpeech(seed = randomSeed()): GeneratedSpeech {
  const topic = TOPICS[Math.abs(seed) % TOPICS.length];
  if (!topic) throw new Error("No speech topics are configured.");

  const words: ReferenceWord[] = [];
  const blocks: SpeechBlock[] = topic.blocks.map((sourceBlock, blockIndex) => {
    const blockWords = tokenizeBlock(sourceBlock.text).map((text, wordIndex) => {
      const index = words.length + wordIndex;
      return {
        id: `word-${seed}-${index}`,
        index,
        blockIndex,
        text,
        normalized: normalizeWord(text, sourceBlock.language),
        language: sourceBlock.language,
      } satisfies ReferenceWord;
    });
    words.push(...blockWords);

    return {
      id: `block-${seed}-${blockIndex}`,
      index: blockIndex,
      language: sourceBlock.language,
      direction: sourceBlock.language === "ar" ? "rtl" : "ltr",
      words: blockWords,
    } satisfies SpeechBlock;
  });

  if (words.length !== 200) {
    throw new Error(`Generated speech must contain 200 words; found ${words.length}.`);
  }

  return {
    id: `speech-${seed}`,
    title: topic.title,
    seed,
    blocks,
    words,
  };
}
