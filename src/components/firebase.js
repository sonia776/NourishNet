
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyCHsLQ6d8756EvchvWkZgwiGxrSVOO1I_c",
  authDomain: "nourishnet-8a370.firebaseapp.com",
  projectId: "nourishnet-8a370",
  storageBucket: "nourishnet-8a370.firebasestorage.app",
  messagingSenderId: "935994068639",
  appId: "1:935994068639:web:a31232b517e4eea7da9caa",
  measurementId: "G-LY319H8C3V"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);