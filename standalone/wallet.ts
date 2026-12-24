/** The sample account has no real wallet: nothing is signed and nothing leaves this file. */
export const sampleWallet = '0x1111111111111111111111111111111111111111';
const signer = { signTypedData: async () => '0x' };

export const ensureAccountWallet = async () => sampleWallet;
export const walletForAccount = async () => signer as never;
export const backupWallet = async () => {
  throw new Error('The sample account has no wallet to back up.');
};
export const restoreWallet = async () => {
  throw new Error('The sample account has no wallet to restore.');
};
