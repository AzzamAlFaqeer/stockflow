# StockFlow app (Flutter)

Arabic-first RTL client for the StockFlow API (`../api`, contract in `../docs/API.md`).

```
flutter pub get
flutter run --dart-define=API_URL=http://10.0.2.2:3000        # Android emulator
flutter run -d chrome --dart-define=API_URL=http://localhost:3000
flutter test
flutter analyze --no-fatal-infos
```

Demo login (API started in demo mode): `demo-admin`, `demo-manager`, `demo-viewer`, password `demo-password-123`. Synthetic data only.

Layout: see `../docs/ARCHITECTURE.md`.
