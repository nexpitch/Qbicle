// De TOTP-code staat in het platform, zodat de cockpit en de klantomgeving (partnerportaal) dezelfde gebruiken.
export { base32Decode, base32Encode, newTotpSecret, otpauthUri, stepAt, totpCode, verifyTotp } from '@qbicle/platform';
