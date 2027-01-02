package cn.moon.pet;

import android.app.AlertDialog;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.webkit.*;
import android.view.ViewGroup;
import java.io.*;
import java.util.*;
import org.json.*;

final class AccountSync {
    private static final String HOST="appassets.androidplatform.net";
    private final Main main;
    private WebView web;
    private boolean ready;
    AccountSync(Main main){
        this.main=main;
    }
    static void init(){
        Moon.db.execSQL("create table if not exists account_state(part integer primary key, value text not null)");
        Moon.db.execSQL("create table if not exists account_revision(id integer primary key, rev integer not null)");
        Moon.db.execSQL("insert or ignore into account_revision values(1,0)");
        try{Lan.bind(account(),false);}catch(Exception e){Lan.bind(null,true);}
    }
    private static JSONObject account()throws Exception{
        StringBuilder encrypted=new StringBuilder();
        try(Cursor c=Moon.db.rawQuery("select value from account_state order by part",null)){
            while(c.moveToNext())encrypted.append(c.getString(0));
        }
        return encrypted.length()==0?null:new JSONObject(Moon.crypt(encrypted.toString(),false));
    }
    static boolean connected(){
        try(Cursor c=Moon.db.rawQuery("select 1 from account_state limit 1",null)){return c.moveToFirst();}
    }
    private static volatile long memorySession;
    static long memorySession(){return memorySession;}
    static boolean writeIfCurrent(long session,Runnable change){
        SQLiteDatabase db=Moon.db;db.beginTransaction();
        try{
            if(session!=memorySession)return false;
            change.run();
            db.setTransactionSuccessful();return true;
        }finally{db.endTransaction();}
    }
    private WebView view(){
        if(web!=null)return web;
        web=new WebView(main);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Store(),"AccountStore");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                Uri u=r.getUrl();
                if("https".equals(u.getScheme())&&HOST.equals(u.getHost())){
                    String path=u.getPath();
                    if(path!=null&&path.matches("/account/(index\\.html|android\\.js|sync\\.js|panel\\.js|project\\.js)")){
                        try{return new WebResourceResponse(path.endsWith(".html")?"text/html":"application/javascript",
                            "UTF-8",main.getAssets().open(path.substring(1)));}
                        catch(IOException ignored){}
                    }
                }else if(!r.isForMainFrame()&&"https".equals(u.getScheme())&&u.getHost()!=null
                    &&(u.getHost().matches("[a-z0-9-]+\\.supabase\\.co")
                    ||("120.48.112.243".equals(u.getHost())&&u.getPort()==27643)))return null;
                return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",Collections.emptyMap(),null);
            }
            @Override public void onPageFinished(WebView v,String url){
                if(url.equals("https://"+HOST+"/account/index.html")){
                    ready=true;
                    v.evaluateJavascript("if (!window.showAccount) document.body.textContent='请更新 Android System WebView 后重试。'",null);
                }
            }
        });
        web.loadUrl("https://"+HOST+"/account/index.html");
        return web;
    }
    void show(){
        WebView page=view();
        if(page.getParent() instanceof ViewGroup parent)parent.removeView(page);
        AlertDialog dialog=new AlertDialog.Builder(main).setTitle("账号与同步").setView(page)
            .setNegativeButton("关闭",null).create();
        dialog.setOnDismissListener(d->{if(page.getParent() instanceof ViewGroup parent)parent.removeView(page);});
        dialog.show();
        if(ready)page.evaluateJavascript("window.showAccount && showAccount()",null);
    }
    void tick(){
        if(connected()&&view()!=null&&ready)web.evaluateJavascript("window.syncAccount && syncAccount()",null);
    }
    void close(){
        if(web!=null){
            if(web.getParent() instanceof ViewGroup parent)parent.removeView(web);
            web.removeJavascriptInterface("AccountStore");web.destroy();web=null;
        }
    }
    public static final class Store {
        private JSONObject memories() throws JSONException {
            JSONObject items=new JSONObject();
            try(Cursor c=Moon.db.rawQuery("select body,pin from entries where kind='fact' order by id",null)){
                while(c.moveToNext()){
                    String key=c.getString(0);items.put(key,items.optBoolean(key)||c.getInt(1)!=0);
                }
            }
            return items;
        }
        private int revision(){
            try(Cursor c=Moon.db.rawQuery("select rev from account_revision where id=1",null)){c.moveToFirst();return c.getInt(0);}
        }
        @JavascriptInterface public String read(){
            SQLiteDatabase db=Moon.db;db.beginTransaction();
            try{
                JSONObject account=account();
                return new JSONObject().put("items",memories()).put("account",account==null?JSONObject.NULL:account).put("revision",revision()).toString();
            }catch(Exception e){return "{\"error\":true}";}finally{db.endTransaction();}
        }
        @JavascriptInterface public int write(int rev,String expected,String data){
            SQLiteDatabase db=Moon.db;db.beginTransaction();
            try{
                JSONObject current=memories(),before=new JSONObject(expected),next=new JSONObject(data),items=next.getJSONObject("items");
                if(rev!=revision()||current.length()!=before.length())return 0;
                Iterator<String> keys=current.keys();
                while(keys.hasNext()){
                    String text=keys.next();
                    if(!before.has(text)||before.getBoolean(text)!=current.getBoolean(text))return 0;
                    if(!items.has(text))db.delete("entries","kind='fact' and body=?",new String[]{text});
                }
                keys=items.keys();
                while(keys.hasNext()){
                    String text=keys.next();boolean pin=items.getBoolean(text);
                    if(!current.has(text))db.execSQL("insert into entries(kind,body,stamp,pin,face) values('fact',?,?,?,-1)",
                        new Object[]{text,System.currentTimeMillis(),pin?1:0});
                    else if(current.getBoolean(text)!=pin)db.execSQL("update entries set pin=? where kind='fact' and body=?",new Object[]{pin?1:0,text});
                }
                boolean signedIn=!next.isNull("account"),switching=signedIn!=connected();
                db.delete("account_state",null,null);
                if(signedIn){
                    String secret=Moon.crypt(next.getJSONObject("account").toString(),true);
                    for(int i=0;i<secret.length();i+=64000)db.execSQL("insert into account_state values(?,?)",
                        new Object[]{i,secret.substring(i,Math.min(secret.length(),i+64000))});
                }
                db.execSQL("update account_revision set rev=rev+1 where id=1");
                if(switching)memorySession++;
                Lan.bind(next.optJSONObject("account"),switching);
                db.setTransactionSuccessful();return 1;
            }catch(Exception e){return -1;}finally{db.endTransaction();}
        }
    }
}
