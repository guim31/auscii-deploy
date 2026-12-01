import { GlobeIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ExpectedRecord } from "@/server/deploy/dns";

/** Shown while the DNS records of a site are not managed automatically. */
export function DnsRecordsCard({ records }: { records: ExpectedRecord[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <GlobeIcon className="size-4" /> Réglages du domaine à faire
        </CardTitle>
        <CardDescription>
          La connexion à Gandi n'est pas encore réglée. Ajoutez ces lignes (enregistrements DNS)
          dans l'espace client du fournisseur du nom de domaine. La connexion sécurisée s'active
          toute seule dès que le domaine mène au serveur.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Domaine</TableHead>
              <TableHead>Nom</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Valeur</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {records.map((r) => (
              <TableRow key={r.host}>
                <TableCell>{r.zone}</TableCell>
                <TableCell className="font-mono text-xs">{r.name}</TableCell>
                <TableCell>{r.type}</TableCell>
                <TableCell className="font-mono text-xs">{r.value}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
