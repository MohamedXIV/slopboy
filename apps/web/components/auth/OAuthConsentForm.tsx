'use client';
import {useEffect,useState} from 'react';
import {Alert,Button,Card,Chip,Spinner} from '@heroui/react';
import {authClient} from '../../lib/auth/client';

type PublicClient={client_name?:string|null};

/** The SDK forwards Neon's signed query; never construct OAuth redirect URLs here. */
export default function OAuthConsentForm({clientId,requestedScope}:{clientId:string;requestedScope:string}){
  const [client,setClient]=useState<PublicClient|null>(null);
  const [loading,setLoading]=useState(true);
  const [submitting,setSubmitting]=useState(false);
  const [error,setError]=useState('');

  useEffect(()=>{
    let cancelled=false;
    authClient.oauth2.publicClient({query:{client_id:clientId}})
      .then(({data,error:clientError})=>{
        if(cancelled)return;
        if(clientError||!data)throw clientError??new Error('Unknown OAuth client');
        setClient(data);
      })
      .catch(()=>{if(!cancelled)setError('Could not verify this OAuth client. Restart the connection from the app.');})
      .finally(()=>{if(!cancelled)setLoading(false);});
    return ()=>{cancelled=true;};
  },[clientId]);

  async function decide(accept:boolean){
    if(!client||submitting)return;
    setSubmitting(true);setError('');
    try{
      const result=await authClient.oauth2.consent({accept});
      if(result.error)throw result.error;
      // On success the Neon Auth SDK handles the callback redirect itself.
    }catch{
      setError('Authorization could not be completed. Please restart the connection from the app.');
    }finally{setSubmitting(false);}
  }

  const scopes=requestedScope.split(/\s+/).filter(Boolean);

  return <Card className="border border-border p-6">
    <Card.Header className="space-y-3 pb-4">
      <div className="flex items-center gap-2">
        <Chip size="sm" variant="soft" color="accent">SLOPBOY · ACCOUNT ACCESS</Chip>
        <span className="font-mono text-[11px] tracking-[0.12em] text-muted uppercase">OAuth connection</span>
      </div>
      <Card.Title className="text-2xl font-normal tracking-tight">Connect your Slopboy account</Card.Title>
      <Card.Description className="text-sm leading-relaxed text-muted">
        {loading
          ?<span role="status" className="inline-flex items-center gap-2">
            <Spinner size="sm"/>
            <span>Verifying the requesting app…</span>
          </span>
          :client
            ?`${client.client_name||'This application'} is asking to connect to your Slopboy account.`
            :'Unable to load this authorization request.'}
      </Card.Description>
    </Card.Header>
    <Card.Content className="space-y-4 border-t border-border py-4">
      <div className="space-y-2">
        <p className="font-mono text-xs tracking-[0.1em] text-muted uppercase">Requested access</p>
        {scopes.length>0
          ?<ul className="flex flex-wrap gap-2" aria-label="Requested OAuth scopes">
            {scopes.map(value=><li key={value}>
              <Chip size="sm" variant="soft" className="font-mono">{value}</Chip>
            </li>)}
          </ul>
          :<p className="text-sm text-muted">Standard account identity access.</p>}
      </div>
      <p className="text-sm leading-relaxed text-muted">
        Connecting identifies your Slopboy account to this app. Creating private game drafts is a separate permission that you must explicitly approve inside Slopboy; this connection alone does not grant that permission.
      </p>
      {error&&<Alert status="danger"><Alert.Indicator/><Alert.Content>
        <Alert.Title>Authorization failed</Alert.Title>
        <Alert.Description>{error}</Alert.Description>
      </Alert.Content></Alert>}
    </Card.Content>
    <Card.Footer className="flex flex-wrap gap-3 border-t border-border pt-4">
      <Button variant="primary" isDisabled={!client||loading||submitting} isPending={submitting}
        onPress={()=>void decide(true)}>Allow connection</Button>
      <Button variant="secondary" isDisabled={!client||loading||submitting}
        onPress={()=>void decide(false)}>Deny</Button>
    </Card.Footer>
  </Card>;
}
