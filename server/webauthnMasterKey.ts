import crypto from 'crypto';

export interface ParsedCosePublicKey {
  alg: number;
  kty: number;
  spkiDer: Buffer;
  spkiBase64: string;
}

export interface VerifiedWebAuthnRegistration {
  credentialId: string;
  publicKeySpkiBase64: string;
  coseAlg: number;
  signCount: number;
  aaguid: string;
  userPresent: boolean;
  userVerified: boolean;
  backupEligible: boolean;
  backupState: boolean;
  isDeviceBound: boolean;
  rpIdHashHex: string;
}

export interface VerifiedWebAuthnAssertion {
  credentialId: string;
  signCount: number;
  userPresent: boolean;
  userVerified: boolean;
  backupEligible: boolean;
  backupState: boolean;
  rpIdHashHex: string;
}

export function base64UrlToBuffer(input: string): Buffer {
  const clean = String(input || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!clean) return Buffer.alloc(0);
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  return Buffer.from(`${clean}${pad}`, 'base64');
}

export function bufferToBase64Url(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Minimal deterministic RFC 8949 CBOR decoder covering WebAuthn attestationObject & COSE_Key structures.
 */
export function decodeCborValue(buf: Buffer, offset = 0): { value: any; nextOffset: number } {
  if (offset >= buf.length) {
    throw new Error('Unexpected end of CBOR input');
  }
  const initial = buf[offset];
  const major = initial >> 5;
  const additional = initial & 0x1f;
  let cursor = offset + 1;

  const readLen = (add: number): number => {
    if (add < 24) return add;
    if (add === 24) {
      if (cursor + 1 > buf.length) throw new Error('Truncated CBOR uint8');
      const v = buf.readUInt8(cursor);
      cursor += 1;
      return v;
    }
    if (add === 25) {
      if (cursor + 2 > buf.length) throw new Error('Truncated CBOR uint16');
      const v = buf.readUInt16BE(cursor);
      cursor += 2;
      return v;
    }
    if (add === 26) {
      if (cursor + 4 > buf.length) throw new Error('Truncated CBOR uint32');
      const v = buf.readUInt32BE(cursor);
      cursor += 4;
      return v;
    }
    if (add === 27) {
      if (cursor + 8 > buf.length) throw new Error('Truncated CBOR uint64');
      const big = buf.readBigUInt64BE(cursor);
      cursor += 8;
      return Number(big);
    }
    throw new Error(`Unsupported CBOR additional info: ${add}`);
  };

  if (major === 0) {
    return { value: readLen(additional), nextOffset: cursor };
  }
  if (major === 1) {
    return { value: -1 - readLen(additional), nextOffset: cursor };
  }
  if (major === 2) {
    if (additional === 31) {
      const chunks: Buffer[] = [];
      while (cursor < buf.length && buf[cursor] !== 0xff) {
        const chunk = decodeCborValue(buf, cursor);
        chunks.push(Buffer.from(chunk.value));
        cursor = chunk.nextOffset;
      }
      return { value: Buffer.concat(chunks), nextOffset: cursor + 1 };
    }
    const len = readLen(additional);
    if (cursor + len > buf.length) throw new Error('Truncated CBOR byte string');
    const out = buf.subarray(cursor, cursor + len);
    return { value: out, nextOffset: cursor + len };
  }
  if (major === 3) {
    if (additional === 31) {
      const parts: string[] = [];
      while (cursor < buf.length && buf[cursor] !== 0xff) {
        const chunk = decodeCborValue(buf, cursor);
        parts.push(String(chunk.value || ''));
        cursor = chunk.nextOffset;
      }
      return { value: parts.join(''), nextOffset: cursor + 1 };
    }
    const len = readLen(additional);
    if (cursor + len > buf.length) throw new Error('Truncated CBOR text string');
    const out = buf.subarray(cursor, cursor + len).toString('utf8');
    return { value: out, nextOffset: cursor + len };
  }
  if (major === 4) {
    const arr: any[] = [];
    if (additional === 31) {
      while (cursor < buf.length && buf[cursor] !== 0xff) {
        const item = decodeCborValue(buf, cursor);
        arr.push(item.value);
        cursor = item.nextOffset;
      }
      return { value: arr, nextOffset: cursor + 1 };
    }
    const len = readLen(additional);
    for (let i = 0; i < len; i++) {
      const item = decodeCborValue(buf, cursor);
      arr.push(item.value);
      cursor = item.nextOffset;
    }
    return { value: arr, nextOffset: cursor };
  }
  if (major === 5) {
    const map = new Map<string | number, any>();
    if (additional === 31) {
      while (cursor < buf.length && buf[cursor] !== 0xff) {
        const k = decodeCborValue(buf, cursor);
        const v = decodeCborValue(buf, k.nextOffset);
        map.set(k.value, v.value);
        cursor = v.nextOffset;
      }
      return { value: map, nextOffset: cursor + 1 };
    }
    const len = readLen(additional);
    for (let i = 0; i < len; i++) {
      const k = decodeCborValue(buf, cursor);
      const v = decodeCborValue(buf, k.nextOffset);
      map.set(k.value, v.value);
      cursor = v.nextOffset;
    }
    return { value: map, nextOffset: cursor };
  }
  if (major === 6) {
    readLen(additional);
    return decodeCborValue(buf, cursor);
  }
  if (major === 7) {
    if (additional === 20) return { value: false, nextOffset: cursor };
    if (additional === 21) return { value: true, nextOffset: cursor };
    if (additional === 22 || additional === 23) return { value: null, nextOffset: cursor };
    if (additional === 25) return { value: 0, nextOffset: cursor + 2 };
    if (additional === 26) return { value: buf.readFloatBE(cursor), nextOffset: cursor + 4 };
    if (additional === 27) return { value: buf.readDoubleBE(cursor), nextOffset: cursor + 8 };
    return { value: additional, nextOffset: cursor };
  }
  throw new Error(`Unsupported CBOR major type: ${major}`);
}

function encodeDerLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let rem = len;
  while (rem > 0) {
    bytes.unshift(rem & 0xff);
    rem >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function encodeDerSequence(items: Buffer[]): Buffer {
  const body = Buffer.concat(items);
  return Buffer.concat([Buffer.from([0x30]), encodeDerLength(body.length), body]);
}

function encodeDerInteger(raw: Buffer): Buffer {
  let clean = raw;
  while (clean.length > 1 && clean[0] === 0 && (clean[1] & 0x80) === 0) {
    clean = clean.subarray(1);
  }
  if (clean[0] & 0x80) {
    clean = Buffer.concat([Buffer.from([0x00]), clean]);
  }
  return Buffer.concat([Buffer.from([0x02]), encodeDerLength(clean.length), clean]);
}

function encodeDerBitString(bytes: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from([0x00]), bytes]);
  return Buffer.concat([Buffer.from([0x03]), encodeDerLength(body.length), body]);
}

/**
 * Converts a COSE_Key CBOR map (EC2 P-256 alg=-7, EdDSA Ed25519 alg=-8, or RSA RS256 alg=-257) into X.509 SPKI DER.
 */
export function cosePublicKeyToSpki(coseMap: Map<string | number, any>): ParsedCosePublicKey {
  if (!(coseMap instanceof Map)) {
    throw new Error('COSE public key must be a CBOR map');
  }
  const kty = Number(coseMap.get(1));
  const alg = Number(coseMap.get(3));

  if (kty === 2 && alg === -7) {
    const crv = Number(coseMap.get(-1));
    const x = Buffer.from(coseMap.get(-2) || []);
    const y = Buffer.from(coseMap.get(-3) || []);
    if (crv !== 1 || x.length !== 32 || y.length !== 32) {
      throw new Error('Unsupported EC2 curve or coordinate length (expected P-256)');
    }
    const uncompressedPoint = Buffer.concat([Buffer.from([0x04]), x, y]);
    // OID 1.2.840.10045.2.1 (id-ecPublicKey) + OID 1.2.840.10045.3.1.7 (prime256v1)
    const ecAlgId = Buffer.from('301306072a8648ce3d020106082a8648ce3d030107', 'hex');
    const spkiDer = encodeDerSequence([ecAlgId, encodeDerBitString(uncompressedPoint)]);
    crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    return { alg: -7, kty: 2, spkiDer, spkiBase64: spkiDer.toString('base64') };
  }

  if (kty === 1 && alg === -8) {
    const crv = Number(coseMap.get(-1));
    const x = Buffer.from(coseMap.get(-2) || []);
    if (crv !== 6 || x.length !== 32) {
      throw new Error('Unsupported OKP curve or key length (expected Ed25519)');
    }
    // OID 1.3.101.112 (id-Ed25519)
    const edAlgId = Buffer.from('300506032b6570', 'hex');
    const spkiDer = encodeDerSequence([edAlgId, encodeDerBitString(x)]);
    crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    return { alg: -8, kty: 1, spkiDer, spkiBase64: spkiDer.toString('base64') };
  }

  if (kty === 3 && alg === -257) {
    const n = Buffer.from(coseMap.get(-1) || []);
    const e = Buffer.from(coseMap.get(-2) || []);
    if (n.length < 128 || e.length < 1) {
      throw new Error('Invalid RSA COSE public key parameters');
    }
    const rsaPubKey = encodeDerSequence([encodeDerInteger(n), encodeDerInteger(e)]);
    // OID 1.2.840.113549.1.1.1 (rsaEncryption) + NULL
    const rsaAlgId = Buffer.from('300d06092a864886f70d0101010500', 'hex');
    const spkiDer = encodeDerSequence([rsaAlgId, encodeDerBitString(rsaPubKey)]);
    crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    return { alg: -257, kty: 3, spkiDer, spkiBase64: spkiDer.toString('base64') };
  }

  throw new Error(`Unsupported COSE public key type (kty=${kty}, alg=${alg})`);
}

function parseClientDataJson(
  clientDataJsonB64Url: string,
  expectedType: 'webauthn.create' | 'webauthn.get',
  expectedChallenge: string,
  allowedOrigins: string[]
): { buf: Buffer; origin: string; challenge: string } {
  const buf = base64UrlToBuffer(clientDataJsonB64Url);
  if (buf.length === 0) {
    throw new Error('Missing clientDataJSON');
  }
  let parsed: { type?: string; challenge?: string; origin?: string; crossOrigin?: boolean };
  try {
    parsed = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error('Invalid clientDataJSON format');
  }
  if (parsed.type !== expectedType) {
    throw new Error(`Invalid WebAuthn type: expected ${expectedType}`);
  }
  const actualChallenge = String(parsed.challenge || '');
  if (
    actualChallenge.length !== expectedChallenge.length ||
    !crypto.timingSafeEqual(Buffer.from(actualChallenge, 'utf8'), Buffer.from(expectedChallenge, 'utf8'))
  ) {
    throw new Error('WebAuthn challenge mismatch');
  }
  const actualOrigin = String(parsed.origin || '').trim().toLowerCase();
  const normalizedAllowed = allowedOrigins.map((o) => o.trim().toLowerCase()).filter(Boolean);
  if (normalizedAllowed.length > 0 && !normalizedAllowed.includes(actualOrigin)) {
    throw new Error(`WebAuthn origin not allowed: ${actualOrigin}`);
  }
  return { buf, origin: actualOrigin, challenge: actualChallenge };
}

function verifyRpIdHash(authData: Buffer, expectedRpId: string): string {
  if (authData.length < 37) {
    throw new Error('authenticatorData shorter than 37 bytes');
  }
  const rpIdHash = authData.subarray(0, 32);
  const expectedHash = crypto.createHash('sha256').update(expectedRpId.toLowerCase()).digest();
  if (!crypto.timingSafeEqual(rpIdHash, expectedHash)) {
    throw new Error('WebAuthn rpIdHash mismatch');
  }
  return rpIdHash.toString('hex');
}

export function verifyWebAuthnRegistration(params: {
  attestationObject: string;
  clientDataJSON: string;
  expectedChallenge: string;
  expectedRpId: string;
  allowedOrigins: string[];
  rawId?: string;
}): VerifiedWebAuthnRegistration {
  parseClientDataJson(
    params.clientDataJSON,
    'webauthn.create',
    params.expectedChallenge,
    params.allowedOrigins
  );

  const attBuf = base64UrlToBuffer(params.attestationObject);
  const decoded = decodeCborValue(attBuf, 0);
  if (!(decoded.value instanceof Map)) {
    throw new Error('Invalid WebAuthn attestationObject');
  }
  const authData: Buffer = Buffer.from(decoded.value.get('authData') || []);
  const rpIdHashHex = verifyRpIdHash(authData, params.expectedRpId);

  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  const backupEligible = (flags & 0x08) !== 0;
  const backupState = (flags & 0x10) !== 0;
  const attestedDataPresent = (flags & 0x40) !== 0;

  if (!userPresent) {
    throw new Error('User presence (UP) flag was not set by device authenticator');
  }
  if (!userVerified) {
    throw new Error('User biometric / screen-lock verification (UV) is required for Master Key registration');
  }
  if (!backupEligible && backupState) {
    throw new Error('Invalid WebAuthn authenticator flags: backupState cannot be true when backupEligible is false');
  }
  if (!attestedDataPresent || authData.length < 55) {
    throw new Error('Attested credential data missing in WebAuthn registration');
  }

  const signCount = authData.readUInt32BE(33);
  const aaguid = authData.subarray(37, 53).toString('hex');
  const credIdLen = authData.readUInt16BE(53);
  if (credIdLen === 0 || 55 + credIdLen >= authData.length) {
    throw new Error('Invalid WebAuthn credentialId length');
  }
  const credentialIdBuf = authData.subarray(55, 55 + credIdLen);
  const credentialId = bufferToBase64Url(credentialIdBuf);
  const normalizedRawId = params.rawId ? bufferToBase64Url(base64UrlToBuffer(params.rawId)) : '';
  if (normalizedRawId && normalizedRawId !== credentialId) {
    throw new Error('Credential rawId does not match attested credentialId');
  }

  const coseSlice = authData.subarray(55 + credIdLen);
  const coseDecoded = decodeCborValue(coseSlice, 0);
  const parsedKey = cosePublicKeyToSpki(coseDecoded.value);

  return {
    credentialId,
    publicKeySpkiBase64: parsedKey.spkiBase64,
    coseAlg: parsedKey.alg,
    signCount,
    aaguid,
    userPresent,
    userVerified,
    backupEligible,
    backupState,
    isDeviceBound: !backupEligible && !backupState,
    rpIdHashHex,
  };
}

export function verifyWebAuthnAssertion(params: {
  credentialId: string;
  publicKeySpkiBase64: string;
  coseAlg: number;
  storedSignCount: number;
  expectedRpId: string;
  expectedChallenge: string;
  allowedOrigins: string[];
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
  rawId?: string;
}): VerifiedWebAuthnAssertion {
  const expectedCredId = bufferToBase64Url(base64UrlToBuffer(params.credentialId));
  const normalizedRawId = params.rawId ? bufferToBase64Url(base64UrlToBuffer(params.rawId)) : '';
  if (normalizedRawId && normalizedRawId !== expectedCredId) {
    throw new Error('Assertion credential ID does not match Master Key credential');
  }

  const { buf: clientDataBuf } = parseClientDataJson(
    params.clientDataJSON,
    'webauthn.get',
    params.expectedChallenge,
    params.allowedOrigins
  );

  const authData = base64UrlToBuffer(params.authenticatorData);
  const rpIdHashHex = verifyRpIdHash(authData, params.expectedRpId);

  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  const backupEligible = (flags & 0x08) !== 0;
  const backupState = (flags & 0x10) !== 0;
  if (!userPresent) {
    throw new Error('User presence (UP) flag missing in Master Key signature');
  }
  if (!userVerified) {
    throw new Error('Biometric or device screen-lock verification (UV) is required before Master Key signing');
  }
  if (!backupEligible && backupState) {
    throw new Error('Invalid WebAuthn assertion flags: backupState without backupEligible');
  }

  const signCount = authData.readUInt32BE(33);
  if (params.storedSignCount > 0 && signCount <= params.storedSignCount) {
    throw new Error('WebAuthn signature counter rollback detected (possible cloned key)');
  }

  const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
  const signedData = Buffer.concat([authData, clientDataHash]);
  const signatureBuf = base64UrlToBuffer(params.signature);
  if (signatureBuf.length === 0) {
    throw new Error('Empty Master Key signature');
  }

  const spkiDer = Buffer.from(params.publicKeySpkiBase64, 'base64');
  const publicKey = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });

  let signatureValid = false;
  if (params.coseAlg === -8 || publicKey.asymmetricKeyType === 'ed25519') {
    signatureValid = crypto.verify(null, signedData, publicKey, signatureBuf);
  } else {
    const verifier = crypto.createVerify('SHA256');
    verifier.update(signedData);
    verifier.end();
    signatureValid = verifier.verify(publicKey, signatureBuf);
  }
  if (!signatureValid) {
    throw new Error('Cryptographic signature verification failed against registered Master Key public key');
  }

  return {
    credentialId: params.credentialId,
    signCount,
    userPresent,
    userVerified,
    backupEligible,
    backupState,
    rpIdHashHex,
  };
}
