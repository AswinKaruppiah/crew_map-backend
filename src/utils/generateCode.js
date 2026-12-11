import { randomInt } from "node:crypto";

// Digits only, so the code can be typed on a number pad.
const ALPHABET = "0123456789";
export const CODE_LENGTH = 6;

export function generateCode() {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += ALPHABET[randomInt(ALPHABET.length)];
  }
  return code;
}
