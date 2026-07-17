import { SpeechValidator } from "@/components/speech-validator";
import { generateSpeech } from "@/lib/speech";

export default function Home() {
  return <SpeechValidator initialSpeech={generateSpeech(0)} />;
}
