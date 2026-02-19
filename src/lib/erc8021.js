const ERC_SUFFIX = "8021".repeat(8);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function stripHexPrefix(value) {
  if (!value) return "";
  return value.startsWith("0x") || value.startsWith("0X") ? value.slice(2) : value;
}

function normalizeHex(value) {
  const raw = stripHexPrefix(String(value).trim());
  if (raw === "") return "";
  if (!/^[0-9a-fA-F]+$/.test(raw)) return null;
  return raw.length % 2 === 0 ? raw : `0${raw}`;
}

function toHexByte(value) {
  const hex = Number(value).toString(16);
  return hex.padStart(2, "0");
}

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function asciiToHex(value) {
  const bytes = textEncoder.encode(value);
  for (const byte of bytes) {
    if (byte > 0x7f) {
      throw new Error("Builder codes must use 7-bit ASCII characters only.");
    }
  }
  return bytesToHex(bytes);
}

function hexToAscii(hex) {
  if (!hex) return "";
  const pairs = hex.match(/.{1,2}/g) || [];
  const bytes = new Uint8Array(pairs.map((pair) => parseInt(pair, 16)));
  return textDecoder.decode(bytes);
}

function bigIntToMinimalHex(value) {
  let hex = value.toString(16);
  if (hex.length % 2 === 1) hex = `0${hex}`;
  return hex;
}

function hexToSafeNumber(hex) {
  if (!hex) return null;
  try {
    const value = BigInt(`0x${hex}`);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(value);
  } catch (error) {
    return null;
  }
}

function normalizeAddress(value) {
  if (!value) return "";
  const hex = normalizeHex(value);
  if (!hex || hex.length !== 40) return "";
  return `0x${hex.toLowerCase()}`;
}

function parseNonce(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      if (trimmed.startsWith("0x") || trimmed.startsWith("0X")) {
        return BigInt(trimmed);
      }
      if (/^[0-9]+$/.test(trimmed)) {
        return BigInt(trimmed);
      }
    } catch (error) {
      return null;
    }
  }
  return null;
}

function parseUserOpAt(argsHex, elementStart, fieldCount) {
  const headSize = fieldCount * 64;
  if (elementStart + headSize > argsHex.length) return null;

  const senderWord = argsHex.slice(elementStart, elementStart + 64);
  const nonceWord = argsHex.slice(elementStart + 64, elementStart + 128);
  const callDataOffsetWord = argsHex.slice(
    elementStart + 3 * 64,
    elementStart + 4 * 64
  );

  const sender = normalizeAddress(`0x${senderWord.slice(24)}`);
  if (!sender) return null;

  let nonce;
  try {
    nonce = BigInt(`0x${nonceWord}`);
  } catch (error) {
    return null;
  }

  const callDataOffset = hexToSafeNumber(callDataOffsetWord);
  if (callDataOffset === null || callDataOffset < fieldCount * 32) return null;

  const callDataStart = elementStart + callDataOffset * 2;
  if (callDataStart + 64 > argsHex.length) return null;

  const callDataLength = hexToSafeNumber(argsHex.slice(callDataStart, callDataStart + 64));
  if (callDataLength === null) return null;

  const callDataHexStart = callDataStart + 64;
  const callDataHexLength = callDataLength * 2;
  if (callDataHexStart + callDataHexLength > argsHex.length) return null;

  const callData = `0x${argsHex.slice(callDataHexStart, callDataHexStart + callDataHexLength)}`;
  return { sender, nonce, callData, fieldCount };
}

function parseUserOpArray(argsHex) {
  const opsOffset = hexToSafeNumber(argsHex.slice(0, 64));
  if (opsOffset === null) return null;
  const opsStart = opsOffset * 2;
  if (opsStart + 64 > argsHex.length) return null;

  const opCount = hexToSafeNumber(argsHex.slice(opsStart, opsStart + 64));
  if (opCount === null) return null;

  const offsetsStart = opsStart + 64;
  const elementsBase = opsStart + 64;
  if (offsetsStart + opCount * 64 > argsHex.length) return null;

  const offsets = [];
  for (let i = 0; i < opCount; i += 1) {
    const offsetHex = argsHex.slice(offsetsStart + i * 64, offsetsStart + (i + 1) * 64);
    const offset = hexToSafeNumber(offsetHex);
    if (offset === null) return null;
    offsets.push(offset);
  }

  return { opCount, elementsBase, offsets };
}

function parseSchema0(restHex) {
  if (restHex.length < 2) {
    throw new Error("Missing builder code length.");
  }
  const codesLength = parseInt(restHex.slice(-2), 16);
  const remaining = restHex.slice(0, -2);
  const codesHex = remaining.slice(-codesLength * 2);
  if (codesHex.length !== codesLength * 2) {
    throw new Error("Builder code length does not match data size.");
  }
  const codes = hexToAscii(codesHex);
  return {
    codes,
    codesList: codes.split(",").map((code) => code.trim()).filter(Boolean),
  };
}

function parseSchema1(restHex) {
  if (restHex.length < 2) {
    throw new Error("Missing builder code length.");
  }
  const codesLength = parseInt(restHex.slice(-2), 16);
  let remaining = restHex.slice(0, -2);
  const codesHex = remaining.slice(-codesLength * 2);
  if (codesHex.length !== codesLength * 2) {
    throw new Error("Builder code length does not match data size.");
  }
  remaining = remaining.slice(0, -codesLength * 2);
  if (remaining.length < 2) {
    throw new Error("Missing registry chain id length.");
  }
  const chainIdLength = parseInt(remaining.slice(-2), 16);
  remaining = remaining.slice(0, -2);
  const chainIdHex = remaining.slice(-chainIdLength * 2);
  if (chainIdHex.length !== chainIdLength * 2) {
    throw new Error("Registry chain id length does not match data size.");
  }
  remaining = remaining.slice(0, -chainIdLength * 2);
  const addressHex = remaining.slice(-40);
  if (addressHex.length !== 40) {
    throw new Error("Missing registry address.");
  }

  const codes = hexToAscii(codesHex);
  const chainId = chainIdHex ? BigInt(`0x${chainIdHex}`) : 0n;

  return {
    codes,
    codesList: codes.split(",").map((code) => code.trim()).filter(Boolean),
    codeRegistryChainId: chainId.toString(10),
    codeRegistryAddress: `0x${addressHex}`,
  };
}

export function decode8021(hexInput) {
  const normalized = normalizeHex(hexInput);
  if (normalized === null) {
    return { attributed: false, error: "Input must be a hex string." };
  }
  if (!normalized) {
    return { attributed: false, error: "Provide calldata or suffix to decode." };
  }
  const lower = normalized.toLowerCase();
  if (!lower.endsWith(ERC_SUFFIX)) {
    return { attributed: false, error: "Suffix does not end with the 8021 marker." };
  }

  let remaining = lower.slice(0, -ERC_SUFFIX.length);
  if (remaining.length < 2) {
    return { attributed: false, error: "Missing schema id." };
  }
  const schemaIdHex = remaining.slice(-2);
  const schemaId = parseInt(schemaIdHex, 16);
  remaining = remaining.slice(0, -2);

  try {
    if (schemaId === 0) {
      const parsed = parseSchema0(remaining);
      return { attributed: true, schemaId, ...parsed };
    }
    if (schemaId === 1) {
      const parsed = parseSchema1(remaining);
      return { attributed: true, schemaId, ...parsed };
    }
    if (schemaId === 2) {
      return {
        attributed: true,
        schemaId,
        cborData: remaining ? `0x${remaining}` : "",
      };
    }
    return { attributed: true, schemaId, schemaData: remaining ? `0x${remaining}` : "" };
  } catch (error) {
    return { attributed: true, schemaId, error: error.message };
  }
}

export function encode8021({
  schemaId,
  codes,
  codeRegistryChainId,
  codeRegistryAddress,
  cborData,
}) {
  const schema = Number(schemaId);
  const schemaIdHex = toHexByte(schema);

  if (schema === 0 || schema === 1) {
    const cleanedCodes = codes
      .split(",")
      .map((code) => code.trim())
      .filter(Boolean);
    if (cleanedCodes.length === 0) {
      throw new Error("Enter at least one builder code.");
    }
    const codesString = cleanedCodes.join(",");
    const codesHex = asciiToHex(codesString);
    const codesLength = codesHex.length / 2;
    if (codesLength > 255) {
      throw new Error("Builder codes are too long for a single-byte length.");
    }
    const codesLengthHex = toHexByte(codesLength);

    if (schema === 0) {
      return `0x${codesHex}${codesLengthHex}${schemaIdHex}${ERC_SUFFIX}`;
    }

    if (!codeRegistryChainId) {
      throw new Error("Enter a registry chain id.");
    }
    if (!codeRegistryAddress) {
      throw new Error("Enter a registry address.");
    }

    const chainIdBigInt = BigInt(codeRegistryChainId);
    const chainIdHex = bigIntToMinimalHex(chainIdBigInt);
    const chainIdLength = chainIdHex.length / 2;
    if (chainIdLength > 255) {
      throw new Error("Registry chain id is too large.");
    }
    const chainIdLengthHex = toHexByte(chainIdLength);

    const addressHex = normalizeHex(codeRegistryAddress);
    if (!addressHex || addressHex.length !== 40) {
      throw new Error("Registry address must be a 20-byte hex address.");
    }

    return `0x${addressHex}${chainIdHex}${chainIdLengthHex}${codesHex}${codesLengthHex}${schemaIdHex}${ERC_SUFFIX}`;
  }

  if (schema === 2) {
    const cborHex = normalizeHex(cborData);
    if (!cborHex) {
      throw new Error("Enter CBOR data in hex form.");
    }
    return `0x${cborHex}${schemaIdHex}${ERC_SUFFIX}`;
  }

  throw new Error("Unsupported schema id.");
}

export function extractUserOpCallDataFromHandleOpsInput(input, sender, nonce) {
  const normalized = normalizeHex(input);
  if (!normalized || normalized.length < 8) {
    return { error: "Bundler transaction input is missing or invalid." };
  }

  const argsHex = normalized.slice(8);
  const parsedArray = parseUserOpArray(argsHex);
  if (!parsedArray) {
    return { error: "Unable to decode the user operation array." };
  }

  if (parsedArray.opCount === 0) {
    return { error: "No user operations found in handleOps input." };
  }

  const targetSender = normalizeAddress(sender);
  const targetNonce = parseNonce(nonce);
  const requireMatch = Boolean(targetSender) || targetNonce !== null;
  const fieldCounts = [11, 9];

  for (let i = 0; i < parsedArray.opCount; i += 1) {
    const offset = parsedArray.offsets[i];
    const elementStart = parsedArray.elementsBase + offset * 2;

    for (const fieldCount of fieldCounts) {
      const parsed = parseUserOpAt(argsHex, elementStart, fieldCount);
      if (!parsed) continue;
      if (requireMatch) {
        if (targetSender && parsed.sender !== targetSender) continue;
        if (targetNonce !== null && parsed.nonce !== targetNonce) continue;
      }
      return {
        callData: parsed.callData,
        sender: parsed.sender,
        nonce: parsed.nonce.toString(10),
        fieldCount: parsed.fieldCount,
      };
    }
  }

  return { error: "Matching user operation not found in handleOps input." };
}

export function getSuffixMarker() {
  return ERC_SUFFIX;
}

export function normalizeRpcUrl(value) {
  return value?.trim() || "";
}

export function normalizeHash(value) {
  return value?.trim() || "";
}

export function isHex(value) {
  return Boolean(value && /^0x[0-9a-fA-F]+$/.test(value));
}

export function formatSchemaLabel(schemaId) {
  if (schemaId === null || schemaId === undefined || Number.isNaN(schemaId)) {
    return "—";
  }
  if (schemaId === 0) return "Schema 0 (Canonical)";
  if (schemaId === 1) return "Schema 1 (Custom)";
  if (schemaId === 2) return "Schema 2 (CBOR Data)";
  return `Schema ${schemaId}`;
}
