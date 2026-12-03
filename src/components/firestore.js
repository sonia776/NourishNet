
import { getFirestore } from "firebase/firestore";
import { app } from "./firebase.js";

// Initialize Firestore database
export const db = getFirestore(app);
