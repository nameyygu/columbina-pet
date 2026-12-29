package cn.moon.pet;
// Compile-time and test stub only. Never ship it: the APK already defines Moon.
final class Moon {
    static android.database.sqlite.SQLiteDatabase db;
    static boolean nativeOn,adult;
    static boolean flag(String s){return adult && Intimacy.KEY.equals(s) || s.equals("plus_images") || nativeOn && (s.equals("plus_native") || s.equals("plus_auto"));}
    static String get(String s,String fallback){return fallback;}
    static void put(String s,String v){throw new AssertionError();}
    static String crypt(String s,boolean b) throws Exception {throw new AssertionError();}
    static void toast(String message){throw new AssertionError();}
}
