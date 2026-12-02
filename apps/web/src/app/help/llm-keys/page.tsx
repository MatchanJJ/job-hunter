import { permanentRedirect } from 'next/navigation';

// The full setup guide replaced this page; old links land on its AI key section.
export default function LlmKeysHelp() {
  permanentRedirect('/help#ai-key');
}
