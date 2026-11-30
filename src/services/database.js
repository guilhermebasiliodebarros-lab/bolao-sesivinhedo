import * as firestore from 'firebase/firestore'
import * as realtime from './realtimeDatabase.js'
import { usesRealtimeDatabase } from '../config/database.js'

const database = usesRealtimeDatabase ? realtime : firestore
export const { collection, doc, getDoc, getDocs, getDocFromServer, getDocsFromServer, getCountFromServer, deleteDoc, setDoc, updateDoc, limit, orderBy, query, where, refEqual, queryEqual, onSnapshot, runTransaction, serverTimestamp, writeBatch } = database
export const { Timestamp } = firestore
