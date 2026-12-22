import { createContext, useContext, useState, useEffect } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithCredential,
  GoogleAuthProvider,
  signOut,
  signInAnonymously,
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { auth, db } from '../firebase/config';
import { roleAtLeast, roleFromProfile } from '../utils/roles';
import { collection, doc, onSnapshot, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { isBootstrapAdmin } from '../config/admins';

const AuthContext = createContext(undefined);

const OFFLINE_KEY = 'mycohub.offlineUser';
// If Firebase never answers (blocked network, bad config), stop waiting after this long.
const AUTH_TIMEOUT_MS = 6000;

const readOfflineUser = () => {
  try {
    const raw = localStorage.getItem(OFFLINE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [offlineUser, setOfflineUser] = useState(readOfflineUser);
  const [firebaseProfile, setFirebaseProfile] = useState(null);
  const [loading, setLoading] = useState(() => !!auth && !readOfflineUser());

  // A Firebase account always wins over a local offline session.
  const user = firebaseProfile ?? offlineUser;

  // A suspended account keeps only the base role's abilities (the rules enforce this too).
  const hasRole = (requiredRole) => roleAtLeast(user?.suspended ? 'COLLECTOR' : user?.role, requiredRole);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }

    const timeout = setTimeout(() => setLoading(false), AUTH_TIMEOUT_MS);

    let stopProfile = () => {};

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      stopProfile();
      stopProfile = () => {};
      if (!firebaseUser) {
        setFirebaseProfile(null);
        clearTimeout(timeout);
        setLoading(false);
        return;
      }

      const fallback = {
        id: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName: firebaseUser.displayName || (firebaseUser.isAnonymous ? 'Guest Researcher' : 'Researcher'),
        role: 'COLLECTOR',
        joinedAt: new Date(),
      };
      const done = (profile) => {
        setFirebaseProfile(profile);
        clearTimeout(timeout);
        setLoading(false);
      };

      if (!db) {
        done(fallback);
        return;
      }

      // The role and any suspension come from the profile, which only an admin
      // can change (see firestore.rules). Listening keeps them current, so an
      // admin's change applies without signing out.
      const ref = doc(db, 'users', firebaseUser.uid);
      const owner = isBootstrapAdmin(firebaseUser);
      let creating = false;
      let promoting = false;
      stopProfile = onSnapshot(
        ref,
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (owner) {
              // The owner's account is always an admin (firestore.rules agrees).
              done({ ...fallback, ...data, role: 'ADMIN', suspended: false });
              // Record it on the profile once, with an audit entry, so others see it.
              if (data.role !== 'ADMIN' && !promoting) {
                promoting = true;
                const logRef = doc(collection(db, 'adminLog'));
                const batch = writeBatch(db);
                batch.set(logRef, {
                  action: 'role',
                  actorUid: firebaseUser.uid,
                  actorName: data.displayName || fallback.displayName,
                  targetUid: firebaseUser.uid,
                  targetName: data.displayName || fallback.displayName,
                  before: roleFromProfile(data),
                  after: 'ADMIN',
                  reason: 'Owner account',
                  at: serverTimestamp(),
                });
                batch.update(ref, { role: 'ADMIN', adminUpdatedAt: serverTimestamp(), lastAdminLog: logRef.id });
                batch.commit().catch((e) => console.warn('Could not record the owner admin role:', e));
              }
              return;
            }
            done({ ...fallback, ...data, role: roleFromProfile(data), suspended: data.suspended === true });
          } else if (!creating) {
            // Security rules only accept new profiles with the base role.
            creating = true;
            setDoc(ref, fallback).catch((e) => {
              console.error('Profile creation failed, using local profile:', e);
              done(fallback);
            });
          }
        },
        (e) => {
          console.error('Profile sync failed, using local profile:', e);
          done(fallback);
        },
      );
    });

    return () => {
      clearTimeout(timeout);
      stopProfile();
      unsubscribe();
    };
  }, []);

  const login = async () => {
    if (!auth) throw new Error('Firebase Auth is not available');
    if (Capacitor.isNativePlatform()) {
      // Popups don't work in the Android WebView: sign in natively, then hand
      // the Google ID token to the Firebase JS SDK (skipNativeAuth in capacitor.config.ts).
      const result = await FirebaseAuthentication.signInWithGoogle();
      const idToken = result.credential?.idToken;
      if (!idToken) throw new Error('Google sign-in returned no ID token');
      await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
      return;
    }
    await signInWithPopup(auth, new GoogleAuthProvider());
  };

  const loginGuest = async () => {
    if (!auth) throw new Error('Firebase Auth is not available');
    await signInAnonymously(auth);
  };

  // Local-only session for when the cloud is unreachable. Records stay on this device.
  const loginEmergencyBypass = () => {
    const localUser = offlineUser ?? {
      id: 'local-' + Date.now(),
      email: '',
      displayName: 'Local Researcher',
      role: 'COLLECTOR',
      joinedAt: new Date(),
    };
    try {
      localStorage.setItem(OFFLINE_KEY, JSON.stringify(localUser));
    } catch {
      // Storage blocked: the session lasts until the page is closed.
    }
    setOfflineUser(localUser);
    setLoading(false);
  };

  const logout = async () => {
    try {
      if (Capacitor.isNativePlatform()) await FirebaseAuthentication.signOut();
      if (auth?.currentUser) await signOut(auth);
    } catch (e) {
      console.error('Sign-out failed:', e);
    }
    try {
      localStorage.removeItem(OFFLINE_KEY);
    } catch {
      // ignore
    }
    setFirebaseProfile(null);
    setOfflineUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isOffline: !firebaseProfile && !!offlineUser,
        login,
        loginGuest,
        loginEmergencyBypass,
        logout,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
