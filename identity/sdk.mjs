// Loaded for sign-in or a returning session. No wallet creation or transaction code runs.
import Privy, { LocalStorage } from '@privy-io/js-sdk-core';

export async function connect(appId) {
  const privy = new Privy({ appId, storage: new LocalStorage() });
  await privy.initialize();
  return {
    user: () => privy.user.get(),
    token: () => privy.getAccessToken(),
    async start(provider) {
      const { url } = await privy.auth.oauth.generateURL(provider, location.origin + '/');
      if (new URL(url).protocol !== 'https:') throw new Error('Invalid provider URL');
      return url;
    },
    finish: (code, state) => privy.auth.oauth.loginWithCode(code, state),
    send: email => privy.auth.email.sendCode(email),
    verify: (email, code) => privy.auth.email.loginWithCode(email, code),
    end: () => privy.auth.logout()
  };
}
