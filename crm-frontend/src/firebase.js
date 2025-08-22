// src/firebase.js
import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyAdzS4jOWm3XYwkeWWCMB0tuvmuCax2kgA",
  authDomain: "ashu-stones-records.firebaseapp.com",
  projectId: "ashu-stones-records",
  storageBucket: "ashu-stones-records.firebasestorage.app",
  messagingSenderId: "639114196096",
  appId: "1:639114196096:web:457f51e38d0b254e19e265"
};

export const app = initializeApp(firebaseConfig);
export const rtdb = getDatabase(app);
