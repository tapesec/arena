// Chat of a lobby (gdd-3v3.md, "Chat du salon"): short messages to everyone there, or to one's camp only. The server
// passes them on and keeps none.

export const CHAT_MAX_LENGTH = 120;
// Kept by each browser.
export const CHAT_KEPT = 50;

// Ready-made sentences, read by each in their own language. Those that tell what one plays only go to one's camp.
export const CHAT_PHRASES = [
  { id: "hello", team: false },
  { id: "go", team: false },
  { id: "iHeal", team: true },
  { id: "whoHeals", team: true },
  { id: "iChange", team: true },
] as const;
export type ChatPhrase = (typeof CHAT_PHRASES)[number]["id"];

// What the field takes: as many characters as the server keeps.
export const cutChat = (text: string): string => [...text].slice(0, CHAT_MAX_LENGTH).join("");

export interface ChatMessage {
  // Number of the member (see PartyMemberState), their name and camp when they wrote.
  from: string;
  name: string;
  camp: number;
  // To their camp only.
  team: boolean;
  // One or the other.
  text?: string;
  phrase?: ChatPhrase;
}

// One line, without what cannot be seen (control characters, changes of direction), nor piles of accents. (The joiner and
// the variation selector stay: emojis are made of them.)
export function cleanChatText(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value
    .slice(0, CHAT_MAX_LENGTH * 8)
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Co}\p{Cs}\u00ad\u061c\u115f\u1160\u180e\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\u2800\ufff9-\ufffb\u{1d173}-\u{1d17a}]/gu, "")
    .replace(/(\p{M}{2})\p{M}+/gu, "$1")
    .trim();
  const cut = [...text].slice(0, CHAT_MAX_LENGTH).join("").trim();
  return /[^\s\p{M}\p{Cf}]/u.test(cut) ? cut : "";
}

// The commonest insults, French and English, as whole words: enough for a passing temper, not for who wants around it.
// (Without those that are also an everyday word or a first name: "con", "retard", "negro", "nique", "tapette", "chink", "Kike".)
const INSULTS = new Set(
  (
    "connard connards connasse connasses pute putes salope salopes salaud salauds encule encules enculer batard batards petasse pouffiasse fdp ntm " +
    "tarlouze tafiole pede pedes gouine gouines negre negres bougnoule bougnoules youpin youpins bicot bicots trouduc " +
    "fuck fucks fucker fuckers fucking fucked motherfucker motherfuckers bitch bitches cunt cunts asshole assholes faggot faggots nigger niggers nigga niggas " +
    "whore whores slut sluts retarded tranny trannies kikes wanker wankers twat twats kys rapist"
  ).split(" "),
);
const LOOKALIKES: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s" };

function insulting(word: string): boolean {
  const plain = word
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[013457@$]/g, (c) => LOOKALIKES[c]);
  // (Letters held down: "puuuute".)
  return [plain, plain.replace(/(.)\1{2,}/g, "$1"), plain.replace(/(.)\1{2,}/g, "$1$1")].some((form) => INSULTS.has(form));
}

export const maskInsults = (text: string): string => text.replace(/[\p{L}\p{M}\p{N}@$]+/gu, (word) => (insulting(word) ? "***" : word));
