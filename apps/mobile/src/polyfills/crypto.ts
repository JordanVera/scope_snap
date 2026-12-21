import { getRandomValues } from "expo-crypto";

type RandomValues = (array: ArrayBufferView) => ArrayBufferView;

type CryptoHost = {
  crypto?: {
    getRandomValues?: RandomValues;
  };
};

const root = globalThis as CryptoHost;

if (root.crypto === undefined) {
  root.crypto = {};
}

if (typeof root.crypto.getRandomValues !== "function") {
  root.crypto.getRandomValues = ((array: ArrayBufferView) =>
    getRandomValues(array as Parameters<typeof getRandomValues>[0])) as RandomValues;
}
