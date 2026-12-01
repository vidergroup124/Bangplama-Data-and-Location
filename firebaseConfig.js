// การตั้งค่า Firebase ของระบบแผนที่ข้อมูลและสถานที่สำคัญ สภ.บางปลาม้า (Public Web Config — ความปลอดภัยควบคุมด้วย Firebase Auth + firestore.rules)
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyBPJAa5aVlSPT805RBSigDFH2JdcSZl89w',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'bangplama-data-and-location.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'bangplama-data-and-location',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'bangplama-data-and-location.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '129536840735',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:129536840735:web:4b3217f720b6355c15712a',
};

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.appId &&
    !firebaseConfig.apiKey.startsWith('YOUR_')
  );
}
