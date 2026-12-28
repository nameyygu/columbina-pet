package cn.moon.pet;
import android.app.*;
import android.os.*;
import android.content.*;
import android.media.projection.*;
import android.os.Build;

public class Look extends Activity {
    public void onCreate(Bundle state){
        super.onCreate(state);
        if(state!=null)return;
        if(!Brain.ready()){finish();return;}
        // This activity is translucent on purpose. The app that the user is
        // looking at stays behind the system picker, so returning from the
        // picker does not make the pet's own chat page the captured target.
        MediaProjectionManager manager=getSystemService(MediaProjectionManager.class);
        Intent consent;
        if(Build.VERSION.SDK_INT>=34){
            consent=manager.createScreenCaptureIntent(
                MediaProjectionConfig.createConfigForDefaultDisplay());
        }else consent=manager.createScreenCaptureIntent();
        startActivityForResult(consent,1);
    }
    @Override protected void onDestroy(){
        super.onDestroy();
        if(isFinishing())Moon.ui.postDelayed(()->{
            if(Moon.pet!=null)Moon.pet.syncOverlay();
        },300);
    }
    public void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==1&&result==RESULT_OK&&data!=null){
            try{startForegroundService(new Intent(this,Capture.class).setAction("start").putExtra("grant",data));}
            catch(RuntimeException e){Moon.toast("屏幕授权未能启动，请重试");}
        }
        finish();
    }
}
