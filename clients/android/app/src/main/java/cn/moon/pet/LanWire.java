package cn.moon.pet;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.json.*;

final class LanWire implements Closeable {
    static final int PORT=38471, MAX=16*1024*1024;
    static final SecureRandom RNG=new SecureRandom();
    final Socket socket;
    final String owner;
    SecretKeySpec key;
    String authenticated;
    final DataInputStream in;
    final DataOutputStream out;
    static String hex(byte[] bytes){
        StringBuilder s=new StringBuilder();
        for(byte b:bytes)s.append(Integer.toHexString(256+(b&255)).substring(1));
        return s.toString();
    }
    static String digest(String s)throws Exception{
        return hex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
    }
    LanWire(InetAddress host,String code)throws Exception{
        this(new Socket(),host,code);
    }
    LanWire(Socket socket,InetAddress host,String code)throws Exception{
        this.socket=socket;
        owner=Lan.owner();
        key=parseKey(code);
        try{
            if(host!=null)socket.connect(new InetSocketAddress(host,PORT),3500);
            socket.setSoTimeout(22000);
            in=new DataInputStream(new BufferedInputStream(socket.getInputStream()));
            out=new DataOutputStream(socket.getOutputStream());
        }catch(Exception e){socket.close();throw e;}
    }
    static SecretKeySpec parseKey(String code)throws IOException{
        byte[] k=new byte[16];
        if(!code.matches("[a-f0-9]{32}"))throw new IOException();
        for(int i=0;i<16;i++)k[i]=(byte)Integer.parseInt(code.substring(i*2,i*2+2),16);
        return new SecretKeySpec(k,"AES");
    }
    JSONObject ask(JSONObject req)throws Exception{
        if(!owner.equals(Lan.owner()))throw new IOException("account");
        req.put("owner",owner);
        byte[] intro=new byte[48];in.readFully(intro);
        String challenge=new String(intro,StandardCharsets.US_ASCII);
        byte[] iv=new byte[12],salt=new byte[16];RNG.nextBytes(iv);RNG.nextBytes(salt);
        String nonce=hex(salt);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key,new GCMParameterSpec(128,iv));
        c.updateAAD(("phone:"+challenge).getBytes(StandardCharsets.UTF_8));
        byte[] payload=c.doFinal(req.put("nonce",nonce).toString().getBytes(StandardCharsets.UTF_8));
        if(payload.length+12>MAX)throw new IOException("size");
        out.writeInt(payload.length+12);out.write(iv);out.write(payload);out.flush();
        int size=in.readInt();
        if(size<28||size>MAX)throw new IOException();
        in.readFully(iv);
        byte[] answer=new byte[size-12];in.readFully(answer);
        c.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,iv));
        c.updateAAD(("pc:"+challenge+nonce).getBytes(StandardCharsets.UTF_8));
        JSONObject response=new JSONObject(new String(c.doFinal(answer),StandardCharsets.UTF_8));
        if(!owner.equals(response.opt("owner"))||!owner.equals(Lan.owner()))throw new IOException("account");
        return response;
    }
    String challenge;
    JSONObject receive(List<String> codes)throws Exception{
        byte[] random=new byte[24];RNG.nextBytes(random);challenge=hex(random);
        out.write(challenge.getBytes(StandardCharsets.US_ASCII));out.flush();
        int size=in.readInt();
        if(size<28||size>MAX)throw new IOException("size");
        byte[] iv=new byte[12],payload=new byte[size-12];in.readFully(iv);in.readFully(payload);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        JSONObject req=null;
        for(String code:codes){
            if(authenticated!=null&&!authenticated.equals(code))continue;
            try{
                SecretKeySpec candidate=parseKey(code);
                c.init(Cipher.DECRYPT_MODE,candidate,new GCMParameterSpec(128,iv));
                c.updateAAD(("phone:"+challenge).getBytes(StandardCharsets.UTF_8));
                req=new JSONObject(new String(c.doFinal(payload),StandardCharsets.UTF_8));
                authenticated=code;key=candidate;break;
            }catch(GeneralSecurityException ignored){}
        }
        if(req==null)throw new IOException();
        if(!owner.equals(req.opt("owner"))||!owner.equals(Lan.owner()))throw new IOException("account");
        String nonce=req.getString("nonce");
        if(!nonce.matches("[0-9a-f]{32}"))throw new IOException();
        challenge+=nonce;
        return req;
    }
    void answer(JSONObject res)throws Exception{
        if(!owner.equals(Lan.owner()))throw new IOException("account");
        res.put("owner",owner);
        byte[] iv=new byte[12];RNG.nextBytes(iv);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key,new GCMParameterSpec(128,iv));
        c.updateAAD(("pc:"+challenge).getBytes(StandardCharsets.UTF_8));
        byte[] payload=c.doFinal(res.toString().getBytes(StandardCharsets.UTF_8));
        if(payload.length+12>MAX)throw new IOException("size");
        out.writeInt(payload.length+12);out.write(iv);out.write(payload);out.flush();
    }
    public void close()throws IOException{socket.close();}
}
