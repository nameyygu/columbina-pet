package cn.moon.pet;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.hardware.display.*;
import android.media.*;
import android.media.projection.*;
import android.os.*;
import android.view.*;
import android.content.pm.ServiceInfo;
import android.util.Log;
import static cn.moon.pet.Moon.*;

public class Capture extends Service {
    static Capture active;
    ScreenNote.Preview note;
    Activity host;
    MediaProjection session;
    ImageReader reader;
    VirtualDisplay display;
    Handler h=new Handler(Looper.getMainLooper());
    boolean pending;
    static final String QUESTION="看看这个，直接跟我聊聊你在意的内容就好。";
    static String prompt(String extra){
        String note=stripWhitespace(extra);
        return note.isEmpty()?QUESTION:QUESTION+"\n"+note;
    }
    static String userNote(String prompt){
        if(QUESTION.equals(prompt))return "";
        return prompt.startsWith(QUESTION+"\n")?prompt.substring(QUESTION.length()+1):prompt;
    }
    final Runnable expireNote=()->{if(note!=null){discard(note);toast("预览已过期，截图已丢弃");}};
    final Runnable timeout=()->{if(pending){finishShot();toast("没取到画面，请再试一次");}};
    long expiresAt;
    int width,height;

    public IBinder onBind(Intent i){return null;}
    static boolean isActive(){return active!=null&&active.session!=null&&SystemClock.elapsedRealtime()<active.expiresAt;}
    static long windowMillis(){return Math.max(5,Math.min(120,num("screen_minutes",30)))*60000L;}
    static boolean takingShot(){return active!=null&&active.pending;}
    static boolean composing(){return active!=null&&(active.pending||active.note!=null);}
    static void requestCapture(){requestCapture(main);}
    static boolean requestCapture(Activity from){
        if(!isActive()){toast("屏幕授权已结束，请先授权整个屏幕");return false;}
        if(composing()){toast("请先处理当前截图");return false;}
        if(busy||Brain.pending!=null||pet!=null&&pet.writing){toast("请先完成当前对话");return false;}
        if(!Brain.ready()){toast("请先配置支持图片的 AI");return false;}
        active.host=from;
        active.pending=true;
        if(pet!=null)pet.syncOverlay();
        active.h.postDelayed(active.startShot,from instanceof ScreenNote?620:250);
        active.h.postDelayed(active.timeout,4200);
        return true;
    }
    final Runnable startShot=this::startReader;
    void hostGone(Activity activity){
        if(host!=activity)return;
        if(note!=null)discard(note);
        if(pending)finishShot();
        host=null;
    }
    void finishHost(){
        if(host instanceof ScreenNote&&!host.isFinishing())host.finish();
        host=null;
    }
    void discard(ScreenNote.Preview dialog){
        if(note!=dialog)return;
        h.removeCallbacks(expireNote);
        note=null;
        if(dialog.isShowing())dialog.dismiss();
        dialog.release();
        finishHost();
    }
    PendingIntent stopIntent(){
        return PendingIntent.getService(this,91,new Intent(this,Capture.class).setAction("stop"),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    PendingIntent captureIntent(){
        return PendingIntent.getActivity(this,92,new Intent(this,ScreenNote.class)
            .setAction("capture"),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    void notifySession(){
        Notification n=new Notification.Builder(this,"pet").setSmallIcon(R.drawable.moon)
            .setContentTitle("屏幕观察已开启")
            .setContentText("仅在你点发送后上传预览中的截图")
            .setContentIntent(open())
            .addAction(new Notification.Action.Builder(null,"发送当前屏幕",captureIntent()).build())
            .addAction(new Notification.Action.Builder(null,"停止观察",stopIntent()).build())
            .setOngoing(true).setOnlyAlertOnce(true).build();
        if(Build.VERSION.SDK_INT>=29)startForeground(28,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(28,n);
    }
    public int onStartCommand(Intent intent,int flags,int id){
        String action=intent==null?"":intent.getAction();
        if("stop".equals(action)){stopSelf();return START_NOT_STICKY;}
        Intent grant=null;
        if(intent!=null){
            if(Build.VERSION.SDK_INT>=33)grant=intent.getParcelableExtra("grant",Intent.class);
            else grant=intent.getParcelableExtra("grant");
        }
        if(grant!=null&&!isActive())startSession(grant);
        return START_NOT_STICKY;
    }
    void startSession(Intent grant){
        try{
            // Android 14 requires the media-projection foreground service to
            // be active before getMediaProjection/createVirtualDisplay.
            notifySession();
            session=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,grant);
            if(session==null)throw new IllegalStateException("没有取得屏幕授权");
            active=this;
            expiresAt=SystemClock.elapsedRealtime()+windowMillis();
            session.registerCallback(new MediaProjection.Callback(){public void onStop(){stopSelf();}},h);
            prepareDisplay();
            h.postDelayed(()->{if(this==active&&SystemClock.elapsedRealtime()>=expiresAt)stopSelf();},windowMillis()+1000);
            toast("屏幕观察已开启，接下来一段时间无需重复授权");
        }catch(Exception e){Log.e("ColumbinaCapture","screen session failed",e);toast("屏幕授权失败，请重试");stopSelf();}
    }
    void measureDisplay(){
        WindowManager manager=getSystemService(WindowManager.class);
        Rect bounds;
        if(Build.VERSION.SDK_INT>=30)bounds=manager.getMaximumWindowMetrics().getBounds();
        else{
            Point size=new Point();
            manager.getDefaultDisplay().getRealSize(size);
            bounds=new Rect(0,0,size.x,size.y);
        }
        int w=Math.max(1,bounds.width());
        int h=Math.max(1,bounds.height());
        if(display!=null&&(w!=width||h!=height))display.resize(w,h,getResources().getDisplayMetrics().densityDpi);
        width=w;height=h;
    }
    void prepareDisplay(){
        measureDisplay();
        // Reuse one projection display. Only attach a fresh surface for an explicit tap.
        display=session.createVirtualDisplay("哥伦比娅屏幕观察",width,height,
            getResources().getDisplayMetrics().densityDpi,DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            null,null,h);
        if(display==null)throw new IllegalStateException("投影不可用");
    }
    void startReader(){
        if(!pending||!isActive()){finishShot();return;}
        try{
            measureDisplay();
            reader=ImageReader.newInstance(width,height,PixelFormat.RGBA_8888,2);
            reader.setOnImageAvailableListener(this::onFrame,h);
            display.setSurface(reader.getSurface());
        }catch(Exception e){Log.e("ColumbinaCapture","surface failed",e);finishShot();toast("无法读取屏幕");}
    }
    void onFrame(ImageReader source){
        if(!pending||source!=reader||!isActive())return;
        Bitmap shot;
        try(Image image=source.acquireLatestImage()){
            if(image==null)return;
            Image.Plane p=image.getPlanes()[0];
            int w=image.getWidth(),height=image.getHeight(),stride=p.getRowStride();
            java.nio.ByteBuffer pixels=p.getBuffer();
            // The final row need not contain the padding present on other rows.
            if(stride!=w*4){
                java.nio.ByteBuffer packed=java.nio.ByteBuffer.allocateDirect(w*height*4);
                for(int y=0;y<height;y++){
                    pixels.limit(y*stride+w*4).position(y*stride);
                    packed.put(pixels);
                }
                packed.flip();pixels=packed;
            }
            shot=Bitmap.createBitmap(w,height,Bitmap.Config.ARGB_8888);
            shot.copyPixelsFromBuffer(pixels);
        }catch(Exception e){Log.e("ColumbinaCapture","frame failed",e);finishShot();toast("无法读取画面");return;}
        if(!isActive()||host!=null&&(host.isFinishing()||host.isDestroyed())){
            shot.recycle();finishShot();return;
        }
        try{
            note=new ScreenNote.Preview(this,host,shot);
            finishShot();
            note.show();
            h.postDelayed(expireNote,180000);
        }catch(RuntimeException e){
            Log.e("ColumbinaCapture","preview failed",e);
            if(note!=null)discard(note);else shot.recycle();
            finishShot();toast("无法打开预览，截图未发送");
        }
    }
    void finishShot(){
        h.removeCallbacks(startShot);
        h.removeCallbacks(timeout);
        if(reader!=null){
            try{display.setSurface(null);}catch(Exception ignored){}
            reader.close();reader=null;
        }
        if(!pending)return;
        pending=false;
        if(note==null)finishHost();
        if(pet!=null)pet.syncOverlay();
    }
    void closeSession(){
        h.removeCallbacksAndMessages(null);
        finishShot();
        if(note!=null)discard(note);
        if(display!=null){display.release();display=null;}
        if(session!=null){try{session.stop();}catch(Exception ignored){}session=null;}
        if(active==this)active=null;
    }
    public void onDestroy(){closeSession();super.onDestroy();}
}
