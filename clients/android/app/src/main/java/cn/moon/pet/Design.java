package cn.moon.pet;
import static cn.moon.pet.Moon.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.widget.*;
import android.text.InputType;
import android.graphics.drawable.AnimatedImageDrawable;
import java.io.*;
import java.util.function.*;

class Design {
    static final int BG=0xff0f1218, CARD=0xff1a2230, FG=0xffe8ecf3, MUTED=0xffa1afc6, BLUE=0xff3a5bd9, LINK=0xffa6bcff, PINK=0xffffa9bb;
    static int d(float n){return Math.round(ctx.getResources().getDisplayMetrics().density*n);}
    static Rect windowBounds(WindowManager manager){
        if(android.os.Build.VERSION.SDK_INT>=30)return manager.getCurrentWindowMetrics().getBounds();
        Point size=new Point();
        manager.getDefaultDisplay().getSize(size);
        return new Rect(0,0,size.x,size.y);
    }
    static GradientDrawable box(int color,int r){GradientDrawable g=new GradientDrawable();g.setColor(color);g.setCornerRadius(d(r));return g;}
    static LinearLayout line(Context c,boolean vertical){LinearLayout v=new LinearLayout(c);v.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);v.setGravity(Gravity.CENTER_VERTICAL);return v;}
    static TextView label(Context c,String s,int size,int color){
        TextView v=new TextView(c);v.setText(s);v.setTextSize(size);v.setTextColor(color);v.setGravity(Gravity.CENTER_VERTICAL);v.setLineSpacing(d(2),1);return v;
    }
    static TextView button(Context c,String title,int color,Runnable run){
        TextView v=label(c,title,14,color==0?LINK:Color.WHITE);v.setGravity(Gravity.CENTER);v.setMinHeight(d(42));v.setPadding(d(12),d(6),d(12),d(6));
        v.setTypeface(Typeface.DEFAULT_BOLD);v.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(0x33ffffff),box(color,12),box(Color.WHITE,12)));
        v.setOnClickListener(x->run.run());v.setFocusable(true);return v;
    }
    static EditText input(Context c,String text,String hint,boolean multi){
        EditText e=new EditText(c);e.setHint(hint);e.setHintTextColor(0xff8190aa);e.setTextColor(FG);e.setTextSize(15);e.setText(text);
        GradientDrawable b=box(0xff161b24,12);b.setStroke(d(1),0xff303c50);e.setBackground(b);e.setPadding(d(12),d(11),d(12),d(11));e.setSingleLine(!multi);
        if(multi){e.setGravity(Gravity.TOP);e.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);}
        e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        return e;
    }
    static void flex(LinearLayout row,View v){row.addView(v,new LinearLayout.LayoutParams(0,-2,1));}
    static void gap(LinearLayout row,int n){row.addView(new Space(row.getContext()),d(n),d(n));}
    static final android.util.LruCache<Integer,Bitmap> cache=new android.util.LruCache<>(14);
    static Bitmap sticker(int i){
        Bitmap bm=cache.get(i);if(bm==null)try(InputStream s=ctx.getAssets().open("faces/"+i+".webp")){bm=BitmapFactory.decodeStream(s);cache.put(i,bm);}catch(Exception ignored){}
        return bm;
    }
    static class Doll extends ImageView {
        final Runnable next=()->play(pick(idle),true);
        String current="";
        volatile int generation;
        Doll(Context c){super(c);setScaleType(ScaleType.FIT_CENTER);setContentDescription("哥伦比娅");}
        void play(String name,boolean loop){
            removeCallbacks(next);
            current=name;
            int request=++generation;
            pool.execute(()->{
                if(request!=generation)return;
                try{
                    Drawable frame=ImageDecoder.decodeDrawable(ImageDecoder.createSource(ctx.getAssets(),"anim/"+name+".webp"));
                    ui.post(()->display(request,frame,loop));
                }catch(Exception ex){ui.post(()->display(request,null,loop));}
            });
        }
        void display(int request,Drawable drawable,boolean loop){
            // A new gesture or detaching the view cancels any older decode.
            if(request!=generation||!isAttachedToWindow())return;
            if(getDrawable() instanceof AnimatedImageDrawable old)old.stop();
            if(drawable==null)setImageResource(cn.moon.pet.R.drawable.moon);
            else setImageDrawable(drawable);
            if(drawable instanceof AnimatedImageDrawable a){
                a.setRepeatCount(loop?-1:0);a.start();
            }
            postDelayed(next,loop?20000L+rand.nextInt(16000):5200L);
        }
        void halt(){generation++;removeCallbacks(next);if(getDrawable() instanceof AnimatedImageDrawable a)a.stop();}
        protected void onAttachedToWindow(){super.onAttachedToWindow();play("待机呼吸",true);}
        protected void onDetachedFromWindow(){halt();super.onDetachedFromWindow();}
    }
}
