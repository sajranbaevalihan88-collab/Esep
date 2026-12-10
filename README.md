# Esep (Эсеп) — Умный офлайн-учёт для магазина, стройбазы и опта

Полноценное **Offline-First PWA** веб-приложение с гибридной базой данных (**IndexedDB на устройстве + Firebase Firestore / встроенный SQLite Sync Server**) и входом через **Google / Email (Firebase Auth)**.

## Как устроена база данных (гибридная схема)
1. **Основная база — на самом устройстве (`IndexedDB`):** все операции сохраняются мгновенно (0 мс) и работают на 100% без интернета.
2. **Облако при наличии интернета (`Firebase Firestore` + резервный сервер):** когда вы вошли через Google/Email (Firebase) и есть интернет, изменения автоматически синхронизируются с облаком Firebase и подтягиваются на все ваши устройства (телефон + компьютер). Даже если бесплатный сервер на Render «заснёт» или перезапустится, ваши данные надёжно хранятся на устройстве и в Firebase.

## Подключение Firebase (Google вход и облачная база)
1. Создайте проект в [Firebase Console](https://console.firebase.google.com/).
2. Включите **Authentication → Sign-in method**: `Google` и `Email/Password`.
3. В **Authentication → Settings → Authorized domains** добавьте ваш домен Render (например, `esep.onrender.com`).
4. Включите **Firestore Database** (режим Production) с правилом доступа владельца:
```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /stores/{storeKey}/{document=**} {
      allow read, write: if request.auth != null && storeKey == ('fb_' + request.auth.uid);
    }
  }
}
```
5. В **Project Settings → Your apps → Web app** скопируйте `firebaseConfig` и добавьте переменные `VITE_FIREBASE_*` в **Render → Environment** (или вставьте конфиг прямо в приложении в окне входа / Настройках).

## Локальный запуск и деплой на Render
```bash
npm install
npm run build
npm start
```
Для деплоя на Render подключите репозиторий **Esep** как Blueprint (используется [render.yaml](./render.yaml)).
