{{- define "lupin.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "lupin.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "lupin.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "lupin.selectorLabels" -}}
app.kubernetes.io/name: lupin
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "lupin.labels" -}}
{{ include "lupin.selectorLabels" . }}
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
app.kubernetes.io/version: {{ .root.Chart.AppVersion | quote }}
helm.sh/chart: {{ printf "%s-%s" .root.Chart.Name .root.Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end -}}

{{- define "lupin.image" -}}
{{- $name := default "image" .name -}}
{{- $digest := required (printf "%s digest is required; pin a release sha256 digest with --set images.%s.digest=sha256:..." $name $name) .image.digest -}}
{{- printf "%s@%s" .image.repository $digest -}}
{{- end -}}

{{- define "lupin.spread" -}}
- maxSkew: 1
  topologyKey: topology.kubernetes.io/zone
  whenUnsatisfiable: ScheduleAnyway
  labelSelector:
    matchLabels:
      {{- include "lupin.selectorLabels" (dict "root" .root "component" .component) | nindent 6 }}
- maxSkew: 1
  topologyKey: kubernetes.io/hostname
  whenUnsatisfiable: DoNotSchedule
  labelSelector:
    matchLabels:
      {{- include "lupin.selectorLabels" (dict "root" .root "component" .component) | nindent 6 }}
{{- end -}}
