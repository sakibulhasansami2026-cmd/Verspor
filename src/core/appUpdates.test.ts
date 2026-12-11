import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_OWNER_EMAIL,
  buildSocialHref,
  compareSemver,
  DEFAULT_REMOTE_CONFIG,
  isNewerAppVersion,
  isOwnerAdminEmail,
  isValidHttpsApkUrl,
  isValidSemver,
  sanitizeRemoteConfig,
} from './appUpdates.ts';

test('compareSemver & isNewerAppVersion detect versionCode and semantic updates accurately', () => {
  assert.equal(compareSemver('1.1.0', '1.0.9'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0', '2.0.0'), -1);

  assert.equal(isNewerAppVersion(1, '1.0.0', 2, '1.0.0'), true);
  assert.equal(isNewerAppVersion(2, '1.1.0', 2, '1.2.0'), true);
  assert.equal(isNewerAppVersion(2, '1.1.0', 2, '1.1.0'), false);
  assert.equal(isNewerAppVersion(3, '1.2.0', 2, '1.9.0'), false);
});

test('APK URL validation enforces HTTPS or empty and blocks insecure schemes', () => {
  assert.equal(isValidHttpsApkUrl(''), true);
  assert.equal(isValidHttpsApkUrl('https://github.com/user/vesper/releases/download/v1.1/app.apk'), true);
  assert.equal(isValidHttpsApkUrl('http://insecure.example.com/app.apk'), false);
  assert.equal(isValidHttpsApkUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpsApkUrl('file:///sdcard/app.apk'), false);
});

test('isOwnerAdminEmail requires exact owner email and verified flag', () => {
  assert.equal(isOwnerAdminEmail(APP_OWNER_EMAIL, true), true);
  assert.equal(isOwnerAdminEmail('SAKIBULHASANSAMI2026@GMAIL.COM', true), true);
  assert.equal(isOwnerAdminEmail(APP_OWNER_EMAIL, false), false);
  assert.equal(isOwnerAdminEmail('someone.else@gmail.com', true), false);
  assert.equal(isOwnerAdminEmail(null, true), false);
});

test('sanitizeRemoteConfig clamps bounds and falls back safely on malformed input', () => {
  assert.equal(isValidSemver('1.2.0-beta.1'), true);
  assert.equal(isValidSemver('bad-ver'), false);

  const sanitized = sanitizeRemoteConfig({
    latestVersionName: 'invalid',
    latestVersionCode: -99,
    apkDownloadUrl: 'http://evil.com/x.apk',
    defaultGlassClarityPct: 140,
    defaultAccentColor: 'purple',
    defaultThemeMode: 'neon' as never,
    enableOnlineLyrics: false,
    announcementBanner: '  Hi-Fi Update Ready  ',
  });

  assert.equal(sanitized.latestVersionName, '1.0.0');
  assert.equal(sanitized.latestVersionCode, 1);
  assert.equal(sanitized.apkDownloadUrl, '');
  assert.equal(sanitized.defaultGlassClarityPct, 100);
  assert.equal(sanitized.defaultAccentColor, '#3b82f6');
  assert.equal(sanitized.defaultThemeMode, 'amoled');
  assert.equal(sanitized.enableOnlineLyrics, false);
  assert.equal(sanitized.announcementBanner, 'Hi-Fi Update Ready');
});

test('Developer Credit defaults pre-fill Sakibul Hasan Sami and S-71 Studio and block XSS/http URLs', () => {
  const defaults = sanitizeRemoteConfig({});
  assert.equal(defaults.devName, 'Sakibul Hasan Sami');
  assert.equal(defaults.devStudio, 'S-71 Studio');
  assert.equal(defaults.devEmail, 'mdsakibul863@gmail.com');
  assert.equal(defaults.devWebsiteUrl, 'https://mdsakibul863.github.io');
  assert.equal(defaults.devInstagram, 'sakibulhasansami99');
  assert.equal(defaults.devFacebook, 'sakibulhasansami99');
  assert.equal(defaults.devGithub, 'mdsakibul863');
  assert.equal(defaults.devFooterLabel, DEFAULT_REMOTE_CONFIG.devFooterLabel);

  const cleared = sanitizeRemoteConfig({
    devRole: '',
    devWebsiteUrl: 'http://insecure.example.com',
    devAvatarUrl: '/assets/../secret.png',
    devBannerUrl: '/assets/aistudio/Verspor_Hi-Fi_67aded97.png',
    devInstagram: 'javascript:alert(1)',
    devGithub: '@mdsakibul863',
  });
  assert.equal(cleared.devRole, '');
  assert.equal(cleared.devWebsiteUrl, '');
  assert.equal(cleared.devAvatarUrl, '');
  assert.equal(cleared.devBannerUrl, '/assets/aistudio/Verspor_Hi-Fi_67aded97.png');
  assert.equal(cleared.devInstagram, '');
  assert.equal(cleared.devGithub, 'mdsakibul863');

  assert.equal(buildSocialHref('instagram', '@sakibulhasansami99'), 'https://instagram.com/sakibulhasansami99');
  assert.equal(buildSocialHref('github', 'https://github.com/mdsakibul863'), 'https://github.com/mdsakibul863');
  assert.equal(buildSocialHref('website', 'javascript:alert(1)'), null);
});

