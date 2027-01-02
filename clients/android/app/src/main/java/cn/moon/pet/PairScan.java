package cn.moon.pet;
import android.app.Activity;
import android.content.Intent;
import android.hardware.Camera;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import com.google.zxing.PlanarYUVLuminanceSource;

@SuppressWarnings("deprecation")
public final class PairScan extends Activity implements SurfaceHolder.Callback {
    Camera camera;
    boolean active,ready;
    SurfaceView preview;
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        FrameLayout layout=new FrameLayout(this);preview=new SurfaceView(this);
        preview.getHolder().addCallback(this);layout.addView(preview);
        TextView text=new TextView(this);text.setText("将另一台设备的二维码放在画面中央 · 返回取消");
        text.setGravity(Gravity.CENTER);text.setTextColor(0xffffffff);text.setBackgroundColor(0xaa151921);text.setPadding(20,48,20,48);
        layout.addView(text,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));setContentView(layout);
        if(checkSelfPermission(android.Manifest.permission.CAMERA)!=0)requestPermissions(new String[]{android.Manifest.permission.CAMERA},8);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(results.length==0||results[0]!=0){fail("可改用相册识别或手动配对");return;}
        open();
    }
    void fail(String reason){Toast.makeText(this,reason,Toast.LENGTH_SHORT).show();finish();}
    public void surfaceCreated(SurfaceHolder holder){ready=true;open();}
    public void surfaceChanged(SurfaceHolder holder,int format,int w,int h){}
    public void surfaceDestroyed(SurfaceHolder holder){ready=false;release();}
    @Override protected void onResume(){super.onResume();active=true;open();}
    @Override protected void onPause(){active=false;release();super.onPause();}
    void release(){
        Camera c=camera;camera=null;
        if(c!=null){try{c.stopPreview();}finally{c.release();}}
    }
    void open(){
        if(!ready||!active||camera!=null||checkSelfPermission(android.Manifest.permission.CAMERA)!=0)return;
        try{
            camera=Camera.open();
            Camera.Parameters params=camera.getParameters();
            if(params.getSupportedFocusModes().contains("continuous-picture"))params.setFocusMode("continuous-picture");
            camera.setParameters(params);camera.setDisplayOrientation(90);
            camera.setPreviewDisplay(preview.getHolder());camera.startPreview();next();
        }catch(Exception e){release();fail("无法打开相机，请从相册识别");}
    }
    void next(){
        if(camera==null)return;
        camera.setOneShotPreviewCallback((bytes,c)->{
            if(c!=camera)return;
            Camera.Size size=c.getParameters().getPreviewSize();
            Moon.pool.execute(()->{
                try{
                    String value=PairPage.decode(new PlanarYUVLuminanceSource(bytes,size.width,size.height,0,0,size.width,size.height,false));
                    PairCode.parse(value);
                    runOnUiThread(()->{if(camera==c){setResult(RESULT_OK,new Intent().putExtra("pair",value));finish();}});
                }catch(Exception e){preview.postDelayed(()->{if(camera==c)next();},180);}
            });
        });
    }
}
