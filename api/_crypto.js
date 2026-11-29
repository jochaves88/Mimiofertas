/**
 * Helper de Criptografia AES-256-GCM para Credenciais Sensíveis
 * Utiliza o módulo nativo crypto do Node.js (sem dependências externas)
 */

const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96 bits recomendado para GCM

function getEncryptionKey() {
  const rawKey = process.env.ENCRYPTION_KEY;
  if (!rawKey) {
    throw new Error('ENCRYPTION_KEY não configurada nas variáveis de ambiente da Vercel.');
  }
  // Deriva exatamente 32 bytes (256 bits) de forma determinística
  return crypto.createHash('sha256').update(String(rawKey), 'utf8').digest();
}

/**
 * Criptografa uma string usando AES-256-GCM
 * @param {string} plainText
 * @returns {string} ivHex:authTagHex:cipherHex
 */
function encryptText(plainText) {
  if (typeof plainText !== 'string' || !plainText) {
    return '';
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const cipherText = Buffer.concat([
    cipher.update(plainText, 'utf8'),
    cipher.final()
  ]);

  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${cipherText.toString('hex')}`;
}

/**
 * Descriptografa uma string criptografada com AES-256-GCM
 * @param {string} payload ivHex:authTagHex:cipherHex
 * @returns {string} texto original descriptografado
 */
function decryptText(payload) {
  if (typeof payload !== 'string' || !payload) {
    return '';
  }

  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Formato de carga criptografada inválido.');
  }

  const [ivHex, authTagHex, cipherHex] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const cipherBuffer = Buffer.from(cipherHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(cipherBuffer),
    decipher.final()
  ]);

  return decrypted.toString('utf8');
}

module.exports = {
  encryptText,
  decryptText,
  getEncryptionKey
};
