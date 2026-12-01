/// API address. Android emulator reaches the host machine at 10.0.2.2.
/// Override: flutter run --dart-define=API_URL=http://localhost:3000
const apiBaseUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:3000');
