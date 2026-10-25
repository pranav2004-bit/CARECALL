import 'package:flutter/material.dart';

/// Same palette as the web portal: evergreen + terracotta on warm paper.
class CareColors {
  static const brand = Color(0xFF1D4F45);
  static const brandSoft = Color(0xFFE1ECE7);
  static const accent = Color(0xFFB9532A);
  static const accentSoft = Color(0xFFF7E4D9);
  static const paper = Color(0xFFF5F1E9);
  static const ink = Color(0xFF1A2825);
  static const ink3 = Color(0xFF5F6D69);
  static const line = Color(0xFFE3DBCD);
  static const danger = Color(0xFFB3261E);
  static const dangerSoft = Color(0xFFFBE6E3);
  static const ok = Color(0xFF1F6B45);
  static const okSoft = Color(0xFFDFF1E6);
  static const warn = Color(0xFF8F5200);
  static const warnSoft = Color(0xFFFCEFD6);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: CareColors.brand,
    primary: CareColors.brand,
    secondary: CareColors.accent,
    error: CareColors.danger,
    surface: Colors.white,
  );
  final base = ThemeData(colorScheme: scheme, useMaterial3: true);
  return base.copyWith(
    scaffoldBackgroundColor: CareColors.paper,
    // Larger base text for older users.
    textTheme: Typography.englishLike2021.merge(base.textTheme).apply(bodyColor: CareColors.ink, displayColor: CareColors.ink, fontSizeFactor: 1.08),
    appBarTheme: const AppBarTheme(backgroundColor: CareColors.paper, foregroundColor: CareColors.ink, elevation: 0, scrolledUnderElevation: 0),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: const BorderSide(color: CareColors.line)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(minimumSize: const Size(48, 52), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(minimumSize: const Size(48, 52), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: CareColors.line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: CareColors.line)),
    ),
    navigationBarTheme: const NavigationBarThemeData(backgroundColor: Colors.white, indicatorColor: CareColors.brandSoft),
  );
}
