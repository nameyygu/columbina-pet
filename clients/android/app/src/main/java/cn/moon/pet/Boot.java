package cn.moon.pet;
import android.content.*;
public class Boot extends BroadcastReceiver {
    public void onReceive(Context c,Intent i){
        if(Intent.ACTION_BOOT_COMPLETED.equals(i.getAction())&&Moon.flag("boot")&&Moon.flag("enabled")){
            try{c.startForegroundService(new Intent(c,PetService.class));}catch(Exception ignored){}
        }
    }
}