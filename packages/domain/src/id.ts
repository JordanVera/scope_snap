import { v7 as uuidv7 } from "uuid";

/** Time-ordered id generated before insert, including on the phone. */
export function createId(): string {
  return uuidv7();
}
