// The AI services a bubble can connect besides Claude. All of them speak the same
// "chat completions" protocol, so one client covers them; only the address differs.
// The addresses are fixed here on purpose: the server never calls an address a visitor typed in.

export const PROVIDERS = {
  openai: { label: "OpenAI (ChatGPT models)", company: "OpenAI", baseUrl: "https://api.openai.com/v1", keysAt: "platform.openai.com/api-keys" },
  google: { label: "Google Gemini", company: "Google", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keysAt: "aistudio.google.com/apikey" },
  openrouter: { label: "OpenRouter (many models, one key)", company: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", keysAt: "openrouter.ai/keys" },
  xai: { label: "xAI Grok", company: "xAI", baseUrl: "https://api.x.ai/v1", keysAt: "console.x.ai" },
  deepseek: { label: "DeepSeek", company: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", keysAt: "platform.deepseek.com" },
  mistral: { label: "Mistral", company: "Mistral AI", baseUrl: "https://api.mistral.ai/v1", keysAt: "console.mistral.ai" },
  groq: { label: "Groq", company: "Groq", baseUrl: "https://api.groq.com/openai/v1", keysAt: "console.groq.com/keys" },
} as const;

export type ProviderId = keyof typeof PROVIDERS;
export const PROVIDER_IDS = Object.keys(PROVIDERS) as [ProviderId, ...ProviderId[]];
