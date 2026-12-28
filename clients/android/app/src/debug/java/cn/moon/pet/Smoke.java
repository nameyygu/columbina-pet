package cn.moon.pet;
import static cn.moon.pet.Moon.*;
import android.database.Cursor;
import android.os.Bundle;
import android.util.Log;
import java.io.*;
import java.util.*;

public class Smoke extends Main {
    void log(String s){Log.i("MoonTest",s);}
    void check(boolean ok,String label){if(!ok)throw new AssertionError(label);log("PASS "+label);}
    int count(String k){try(Cursor c=db.rawQuery("select count(*) from entries where kind=?",new String[]{k})){c.moveToFirst();return c.getInt(0);}}
    void memoryExchange() throws Exception {
        File fixture=new File(getCacheDir(),"memory-input.json");
        try(InputStream input=getAssets().open("test-memory.json");OutputStream out=new FileOutputStream(fixture)){
            out.write(read(input).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }
        Map<String,Boolean> incoming=MemoryFile.readFile(getContentResolver(),android.net.Uri.fromFile(fixture));
        db.beginTransaction();
        try{
            db.delete("entries","kind='fact'",null);
            remember("海边散步");
            MemoryFile.merge(incoming);
            MemoryFile.merge(incoming);
            check(count("fact")==2,"memory import is idempotent");
            File output=new File(getCacheDir(),"memory-roundtrip.json");
            MemoryFile.exportFile(getContentResolver(),android.net.Uri.fromFile(output));
            check(MemoryFile.readFile(getContentResolver(),android.net.Uri.fromFile(output)).equals(incoming),"memory round trip with pins");
        }finally{db.endTransaction();}
        log("DONE memory exchange");
    }
    public void onCreate(Bundle saved){
        super.onCreate(saved);
        pool.execute(()->{
            try{memoryExchange();}catch(Throwable e){Log.e("MoonTest","FAIL",e);}
        });
    }
}
