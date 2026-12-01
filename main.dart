import 'package:flutter/material.dart';
import 'screens/products_screen.dart';
import 'services/api_client.dart';

// 10.0.2.2 is the Android emulator's address for the computer running the API.
const apiBaseUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:3000');

void main() => runApp(StockFlowApp(api: ApiClient(apiBaseUrl)));

class StockFlowApp extends StatelessWidget {
  final ApiClient api;
  const StockFlowApp({super.key, required this.api});
  @override
  Widget build(BuildContext context) => MaterialApp(
        debugShowCheckedModeBanner: false,
        title: 'StockFlow',
        theme: ThemeData(colorSchemeSeed: Colors.indigo, useMaterial3: true),
        home: ProductsScreen(api: api),
      );
}
