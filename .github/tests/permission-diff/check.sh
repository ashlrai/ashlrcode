#!/usr/bin/env bash
# Workflow permission diff. Usage: check.sh <base> <head>
# Compares the normalized lines of .github/workflows between base and head and
# fails when head adds more occurrences of an authority-widening line than it
# removes. Re-indenting or moving an existing line is not a widening. Prints
# only file names and the rule name, never file content.
set -euo pipefail
base="$1"; head="$2"
git diff --no-color --no-ext-diff -U0 "$base" "$head" -- '.github/workflows' | perl -e '
use strict; use warnings;
my %rules = (
  "pull_request_target trigger" => qr/^pull_request_target\s*:/,
  "workflow_run trigger"        => qr/^workflow_run\s*:/,
  "id-token write"              => qr/^id-token\s*:\s*write\b/,
  "write-all permissions"       => qr/^permissions\s*:\s*write-all\b/,
  "scope write permission"      => qr/^(?:actions|attestations|checks|contents|deployments|discussions|issues|models|packages|pages|pull-requests|repository-projects|security-events|statuses)\s*:\s*write\b/,
);
my (%net, $file); $file = "";
while (my $l = <STDIN>) {
  chomp $l;
  if ($l =~ m{^\+\+\+ b/(.*)$}) { $file = $1; next }
  if ($l =~ m{^--- }) { next }
  next unless $l =~ /^([+-])(.*)$/;
  my ($sign, $t) = ($1, $2);
  $t =~ s/^\s+//; $t =~ s/\s+$//; $t =~ s/\s+#.*$//;
  for my $name (keys %rules) {
    next unless $t =~ $rules{$name};
    $net{"$file\t$name"} += ($sign eq "+" ? 1 : -1);
  }
}
my $bad = 0;
for my $k (sort keys %net) { next unless $net{$k} > 0; my ($f, $n) = split /\t/, $k; print "::error file=" . $f . "::widened authority: " . $n . "\n"; $bad++ }
print $bad ? "workflow permission diff: $bad widening(s)\n" : "workflow permission diff: no widening\n";
exit($bad ? 1 : 0);
'
