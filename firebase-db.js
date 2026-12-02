import { initializeApp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  doc,
  query,
  where,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyB5qe9oL2pvVVYwg2cMFxFkMJHGuw-befA",
  authDomain: "krishna-research.firebaseapp.com",
  projectId: "krishna-research",
  storageBucket: "krishna-research.firebasestorage.app",
  messagingSenderId: "352672643899",
  appId: "1:352672643899:web:a0ebda234a859497c6d51e",
  measurementId: "G-5QRK7G3JNX"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
const notesRef = collection(db, "research_notes");

/**
 * Add a research note under a specific hub topic.
 * @param {string} topic - e.g. "interior-design", "weapons", "agriculture"
 * @param {object} payload - { title, summary, tags }
 */
export async function createResearchNote(topic, { title, summary, tags = [] }) {
  return await addDoc(notesRef, {
    topic,
    title: title.trim(),
    summary: summary.trim(),
    tags,
    createdAt: serverTimestamp()
  });
}

/**
 * Fetch all notes for a given topic, newest first.
 * @param {string} topic
 */
export async function getResearchNotesByTopic(topic) {
  const q = query(
    notesRef,
    where("topic", "==", topic),
    orderBy("createdAt", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));
}

/**
 * Delete a research note by document ID.
 * @param {string} id
 */
export async function deleteResearchNote(id) {
  return await deleteDoc(doc(db, "research_notes", id));
}