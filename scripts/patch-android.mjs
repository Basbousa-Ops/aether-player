import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const ANDROID_GEN_DIR = path.join(REPO_ROOT, 'src-tauri', 'gen', 'android');
const MANIFEST_PATH = path.join(
  ANDROID_GEN_DIR,
  'app',
  'src',
  'main',
  'AndroidManifest.xml'
);
const JAVA_ROOT = path.join(ANDROID_GEN_DIR, 'app', 'src', 'main', 'java');
const BUILD_GRADLE_PATH = path.join(ANDROID_GEN_DIR, 'app', 'build.gradle.kts');

const OVERLAY_CANDIDATES = [
  path.join(REPO_ROOT, 'src-tauri', 'android-overlay', 'MediaPlaybackService.kt'),
  path.join(REPO_ROOT, 'android-overlay', 'MediaPlaybackService.kt'),
];

const REQUIRED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.WAKE_LOCK',
];

function findFileRecursive(dir, targetName) {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFileRecursive(fullPath, targetName);
      if (found) return found;
    } else if (entry.isFile() && entry.name === targetName) {
      return fullPath;
    }
  }
  return null;
}

function patchManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `AndroidManifest.xml not found at ${manifestPath}. Run "npx tauri android init --ci" first.`
    );
  }

  let content = fs.readFileSync(manifestPath, 'utf8');
  let changed = false;

  // 1. Ensure required permissions exist
  const missingPermissions = REQUIRED_PERMISSIONS.filter(
    (perm) => !content.includes(`android:name="${perm}"`) && !content.includes(`android:name='${perm}'`)
  );

  if (missingPermissions.length > 0) {
    const permLines = missingPermissions
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');
    if (content.includes('<application')) {
      content = content.replace('<application', `${permLines}\n\n    <application`);
      changed = true;
    } else {
      throw new Error('Could not find <application> tag in AndroidManifest.xml');
    }
  }

  // 2. Ensure android:usesCleartextTraffic="true" on <application>
  const appTagMatch = content.match(/<application\b[^>]*>/s);
  if (!appTagMatch) {
    throw new Error('Could not match <application ...> opening tag in AndroidManifest.xml');
  }
  const originalAppTag = appTagMatch[0];
  let updatedAppTag = originalAppTag;

  if (/android:usesCleartextTraffic\s*=/.test(updatedAppTag)) {
    updatedAppTag = updatedAppTag.replace(
      /android:usesCleartextTraffic\s*=\s*["'][^"']*["']/,
      'android:usesCleartextTraffic="true"'
    );
  } else {
    updatedAppTag = updatedAppTag.replace(
      />$/,
      '\n        android:usesCleartextTraffic="true">'
    );
  }

  if (updatedAppTag !== originalAppTag) {
    content = content.replace(originalAppTag, updatedAppTag);
    changed = true;
  }

  // 3. Register MediaPlaybackService inside <application>
  if (!content.includes('.MediaPlaybackService')) {
    const serviceXml = [
      '        <service',
      '            android:name=".MediaPlaybackService"',
      '            android:exported="false"',
      '            android:foregroundServiceType="mediaPlayback" />',
    ].join('\n');

    if (content.includes('</application>')) {
      content = content.replace('</application>', `${serviceXml}\n    </application>`);
      changed = true;
    } else {
      throw new Error('Could not find </application> closing tag in AndroidManifest.xml');
    }
  }

  if (changed) {
    fs.writeFileSync(manifestPath, content, 'utf8');
    console.log(`[patch-android] Patched ${manifestPath}`);
  } else {
    console.log(`[patch-android] Manifest already up to date: ${manifestPath}`);
  }
}

function copyMediaServiceAndPatchMainActivity() {
  const overlayPath = OVERLAY_CANDIDATES.find((p) => fs.existsSync(p));
  if (!overlayPath) {
    throw new Error(
      `MediaPlaybackService.kt overlay not found. Checked: ${OVERLAY_CANDIDATES.join(', ')}`
    );
  }

  const mainActivityPath = findFileRecursive(JAVA_ROOT, 'MainActivity.kt');
  if (!mainActivityPath) {
    throw new Error(`MainActivity.kt not found under ${JAVA_ROOT}`);
  }

  let mainActivity = fs.readFileSync(mainActivityPath, 'utf8');
  const pkgMatch = mainActivity.match(/^\s*package\s+([\w.]+)/m);
  const packageName = pkgMatch ? pkgMatch[1] : 'com.aether.player';

  // Copy MediaPlaybackService.kt with matching package name
  const targetDir = path.dirname(mainActivityPath);
  const targetServicePath = path.join(targetDir, 'MediaPlaybackService.kt');
  let serviceSource = fs.readFileSync(overlayPath, 'utf8');
  if (/^\s*package\s+[\w.]+/m.test(serviceSource)) {
    serviceSource = serviceSource.replace(/^\s*package\s+[\w.]+/m, `package ${packageName}`);
  } else {
    serviceSource = `package ${packageName}\n\n${serviceSource}`;
  }

  const existingService = fs.existsSync(targetServicePath)
    ? fs.readFileSync(targetServicePath, 'utf8')
    : null;
  if (existingService !== serviceSource) {
    fs.writeFileSync(targetServicePath, serviceSource, 'utf8');
    console.log(`[patch-android] Wrote ${targetServicePath} (package ${packageName})`);
  } else {
    console.log(`[patch-android] MediaPlaybackService.kt already up to date`);
  }

  // Patch MainActivity.kt to start MediaPlaybackService idempotently
  if (mainActivity.includes('MediaPlaybackService')) {
    console.log(`[patch-android] MainActivity.kt already starts MediaPlaybackService`);
    return;
  }

  const requiredImports = [
    'import android.content.Intent',
    'import android.os.Build',
    'import android.os.Bundle',
  ];
  const missingImports = requiredImports.filter((imp) => !mainActivity.includes(imp));
  if (missingImports.length > 0) {
    mainActivity = mainActivity.replace(
      /^(\s*package\s+[\w.]+\r?\n)/m,
      `$1\n${missingImports.join('\n')}\n`
    );
  }

  const helperMethod = `
    private fun startAetherMediaService() {
        try {
            val serviceIntent = Intent(this, MediaPlaybackService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent)
            } else {
                startService(serviceIntent)
            }
        } catch (_: Throwable) {
            // Ignore background start or notification permission restrictions
        }
    }
`;

  if (/override\s+fun\s+onCreate\s*\(/.test(mainActivity)) {
    mainActivity = mainActivity.replace(
      /(super\.onCreate\([^)]*\))/,
      '$1\n        startAetherMediaService()'
    );
    const lastBrace = mainActivity.lastIndexOf('}');
    if (lastBrace === -1) {
      throw new Error('Unexpected MainActivity.kt structure: missing closing brace');
    }
    mainActivity =
      mainActivity.slice(0, lastBrace) + helperMethod + mainActivity.slice(lastBrace);
  } else if (/class\s+MainActivity\b[^{]*\{/.test(mainActivity)) {
    const lastBrace = mainActivity.lastIndexOf('}');
    const onCreateBlock = `
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        startAetherMediaService()
    }
${helperMethod}`;
    mainActivity =
      mainActivity.slice(0, lastBrace) + onCreateBlock + mainActivity.slice(lastBrace);
  } else {
    // Class declared without a body, e.g.: class MainActivity : TauriActivity()
    mainActivity = mainActivity.replace(
      /(class\s+MainActivity\b[^\n]*)/,
      `$1 {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        startAetherMediaService()
    }
${helperMethod}}`
    );
  }

  fs.writeFileSync(mainActivityPath, mainActivity, 'utf8');
  console.log(`[patch-android] Patched ${mainActivityPath}`);
}

function ensureGradleSdkVersions(gradlePath) {
  if (!fs.existsSync(gradlePath)) return;
  let content = fs.readFileSync(gradlePath, 'utf8');
  let changed = false;

  content = content.replace(/minSdk\s*=\s*(\d+)/, (match, ver) => {
    if (Number(ver) < 24) {
      changed = true;
      return 'minSdk = 24';
    }
    return match;
  });

  content = content.replace(/targetSdk\s*=\s*(\d+)/, (match, ver) => {
    if (Number(ver) < 34) {
      changed = true;
      return 'targetSdk = 34';
    }
    return match;
  });

  if (changed) {
    fs.writeFileSync(gradlePath, content, 'utf8');
    console.log(`[patch-android] Updated SDK versions in ${gradlePath}`);
  }
}

function main() {
  patchManifest(MANIFEST_PATH);
  copyMediaServiceAndPatchMainActivity();
  ensureGradleSdkVersions(BUILD_GRADLE_PATH);
  console.log('[patch-android] Android project patching complete.');
}

main();
