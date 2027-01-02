package cn.moon.pet;

import java.net.*;
import java.util.function.Predicate;
import java.util.function.LongSupplier;

final class Failover {
    interface Attempt<T> { T call() throws Exception; }
    static boolean transientStatus(int status, boolean refused){
        return !refused && (status==408 || status==429 || status>=500 && status<600);
    }
    static boolean network(Exception e){
        return e instanceof UnknownHostException || e instanceof SocketTimeoutException ||
            e instanceof SocketException || e instanceof java.io.EOFException;
    }
    private volatile long until;
    private final LongSupplier clock;
    Failover(LongSupplier clock){this.clock=clock;}
    void reset(){until=0;}
    <T> T select(boolean preferB,boolean auto,Attempt<T> a,Attempt<T> b,Predicate<Exception> retry)throws Exception{
        Attempt<T> first=preferB?b:a;
        return auto?run(first,preferB?a:b,retry):first.call();
    }
    <T> T run(Attempt<T> primary,Attempt<T> backup,Predicate<Exception> retry)throws Exception{
        boolean reverse=clock.getAsLong()<until;
        try{return (reverse?backup:primary).call();}
        catch(Exception failure){
            if(Thread.currentThread().isInterrupted()||!retry.test(failure))throw failure;
            reset();
            T value=(reverse?primary:backup).call();
            if(!reverse)until=clock.getAsLong()+120000;
            return value;
        }
    }
}
