package cn.moon.pet;

import java.util.*;
import org.json.*;
import static cn.moon.pet.Lan.*;

// Each authenticated phone connection has its own inventory.
final class PhonePeer {
    long last=-1;
    final Map<String,Long> peer=new HashMap<>();
    final Map<String,String> marks=new HashMap<>();
    boolean indexed;
    static String mark(JSONObject x)throws Exception{
        return x.optBoolean("deleted")?"-":mediaSig(x.getString("b"),x.getBoolean("p"),x.optString("pair",""),x.optString("n",""));
    }
    static JSONArray inventory(JSONArray list)throws Exception{
        JSONArray result=new JSONArray();
        for(int i=0;i<list.length();i++){
            JSONObject r=list.getJSONObject(i);
            result.put(new JSONArray().put(r.getString("id")).put(r.getLong("v")).put(mark(r)));
        }
        return result;
    }
    JSONObject exchange(JSONObject req)throws Exception{
        if(req.optBoolean("inventory")){
            indexed=false;
            peer.clear();marks.clear();
            JSONArray index=req.getJSONArray("versions");
            for(int i=0;i<index.length();i++){
                JSONArray item=index.getJSONArray(i);
                peer.put(item.getString(0),item.getLong(1));marks.put(item.getString(0),item.getString(2));
            }
            JSONArray ours=scan(Collections.emptyMap());
            indexed=true;
            return new JSONObject().put("versions",inventory(ours));
        }
        if(!indexed)throw new IllegalStateException();
        indexed=false;
        JSONArray incoming=req.getJSONArray("rows");
        scan(peer);
        applyRows(incoming);
        for(int i=0;i<incoming.length();i++){
            JSONObject r=incoming.getJSONObject(i);
            peer.put(r.getString("id"),r.getLong("v"));marks.put(r.getString("id"),mark(r));
        }
        JSONArray all=scan(Collections.emptyMap()),out=new JSONArray();
        for(int i=0;i<all.length();i++){
            JSONObject x=all.getJSONObject(i);
            String id=x.getString("id");long v=x.getLong("v"),other=peer.getOrDefault(id,0L);
            // Two Android writers can independently allocate the same revision.
            if(v==other&&!mark(x).equals(marks.get(id))){
                v=(v/2+1)*2;
                Moon.db.execSQL("UPDATE lan_map SET rev=? WHERE uid=?",new Object[]{v,id});
                x.put("v",v);
            }
            if(v>other)out.put(x);
        }
        last=version();
        return new JSONObject().put("rows",out);
    }
}
