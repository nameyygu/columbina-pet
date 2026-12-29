package cn.moon.pet;
import java.util.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
class Moon {
    static volatile String persona;
    static Map<String,String> prefs=new HashMap<>();
    static void put(String key,String value){prefs.put(key,value);}
    static String get(String key,String fallback){return prefs.getOrDefault(key,fallback);}
    static void toast(String s){throw new AssertionError();}
}
class StoryMemory { static String characterCard(){return "离线测试角色卡";} }
public class CardCheck {
    static int n;
    static void check(boolean b){if(!b)throw new AssertionError("case "+(n+1));n++;}
    public static void main(String[] args)throws Exception{
        String s=Persona.bundled(null);
        check(Persona.valid(s)&&s.equals("离线测试角色卡"));
        check(Persona.choose("",s).equals(s));
        check(Persona.relation().contains("旅行者空"));
        Moon.put("relation","自然相处");check(Persona.relation().contains("旅行者空"));
        Moon.put("relation","叫我阿明");check(Persona.relation().equals("叫我阿明"));
        Persona.save("我的修改",s);check(Moon.persona.equals("我的修改"));
        check(Persona.choose(Moon.get(Persona.KEY,""),s).equals("我的修改"));
        try {Persona.save("   ",s);throw new AssertionError();}catch(IllegalArgumentException expected){check(Moon.persona.equals("我的修改"));}
        Persona.save(s,s);check(Moon.persona.equals(s)&&Moon.get(Persona.KEY,"").isEmpty());
        check(!Persona.valid(String.join("",Collections.nCopies(22000,s))));
        check(!Persona.valid("a\u0000b"));
        check(Moon.get("relation","").equals("叫我阿明"));
        System.out.println(n+" role card checks passed");
    }
}
