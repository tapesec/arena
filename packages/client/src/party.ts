// Private room of the 3v3, browser side: its code in the address of the page, and what gives this tab its place back.
import { PARTY_PARAM, cleanPartyCode } from "@arena/shared";

const TOKEN_KEY = "arena.partyToken";
let token: string | null = null;

// Secret of this tab: kept when the page is reloaded, another one in another tab (two players on one computer).
export function partyToken(): string {
  if (token) return token;
  try {
    token = sessionStorage.getItem(TOKEN_KEY);
  } catch {
    // Storage unavailable: a new place after a reload.
  }
  if (!token) {
    token = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      // (Same.)
    }
  }
  return token;
}

// Code of the link the page was opened with, or null.
export function partyInAddress(): string | null {
  return typeof location === "undefined" ? null : cleanPartyCode(new URLSearchParams(location.search).get(PARTY_PARAM));
}

// The address follows the room: a reload comes back to it, and the address can be copied as it is.
export function showPartyInAddress(code: string | null) {
  const url = new URL(location.href);
  if (code) url.searchParams.set(PARTY_PARAM, code);
  else url.searchParams.delete(PARTY_PARAM);
  history.replaceState(null, "", url.toString());
}

export const partyLink = (code: string) => `${location.origin}/?${PARTY_PARAM}=${code}`;
